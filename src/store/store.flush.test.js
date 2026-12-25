import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, resetFlush, flushState, subscribeFlush, encKey, chKey, setKey } from './store.js'
import { setAnon } from '../api/anon.js'

const realFetch = globalThis.fetch
afterEach(() => {
  resetFlush()
  resetStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

function stubFetch(handler) {
  const calls = []
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : undefined })
    return handler(url, opts, calls.length)
  }
  return calls
}
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const rec = (over = {}) => ({ id: 'e1', name: 'A', status: 'draft', currency: {}, monsters: [], ...over })
// A PUT handler that echoes the sent body back as the saved record.
const echoPut = () => stubFetch((url, o) => res({ ...o.body ? JSON.parse(o.body) : {}, id: 'e1', status: 'draft' }))
// Resolve once a record reaches a given flush state (for the real-timer debounce test).
const untilState = (cid, id, want) =>
  new Promise((resolve) => {
    const k = encKey(cid, id)
    if (flushState(k) === want) return resolve()
    const un = subscribeFlush(() => { if (flushState(k) === want) { un(); resolve() } })
  })

test('edit marks the record unsaved; flush persists it and reports saved + onSaved(saved)', async () => {
  const calls = echoPut()
  let savedArg = null
  store.encounters.edit('c1', 'e1', rec({ name: 'Edited' }), { onSaved: (s) => { savedArg = s } })
  assert.equal(flushState(encKey('c1', 'e1')), 'unsaved')
  await store.encounters.flush('c1', 'e1')
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 1)
  assert.equal(calls.at(-1).body.name, 'Edited') // buildInput of the working copy
  assert.equal(savedArg.name, 'Edited')
})

test('the debounced timer flushes on its own (no manual flush)', async () => {
  echoPut()
  store.encounters.edit('c1', 'e1', rec({ name: 'Timed' }), {})
  await untilState('c1', 'e1', 'saved') // waits out the 800ms debounce
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
})

test('coalesces multiple edits before a flush into one save of the latest', async () => {
  const calls = echoPut()
  let onSavedCount = 0
  const h = { onSaved: () => { onSavedCount++ } }
  store.encounters.edit('c1', 'e1', rec({ name: 'first' }), h)
  store.encounters.edit('c1', 'e1', rec({ name: 'second' }), h) // resets the debounce
  await store.encounters.flush('c1', 'e1')
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 1, 'only one PUT for the coalesced burst')
  assert.equal(calls.at(-1).body.name, 'second', 'the latest working copy is what persists')
  assert.equal(onSavedCount, 1)
})

test('a failed flush → error state + onError, keeps dirty, and recovers on the next edit', async () => {
  let fail = true
  stubFetch((url, o) => (o.method === 'PUT' && fail ? res({ error: 'boom' }, 500) : res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })))
  let errArg = null
  store.encounters.edit('c1', 'e1', rec({ name: 'X' }), { onError: (e) => { errArg = e } })
  await store.encounters.flush('c1', 'e1')
  assert.equal(flushState(encKey('c1', 'e1')), 'error')
  assert.ok(errArg, 'onError fired')
  // recover
  fail = false
  store.encounters.edit('c1', 'e1', rec({ name: 'Y' }), {})
  await store.encounters.flush('c1', 'e1')
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
})

test('a second flush while one is in flight does not double-write (concurrent guard)', async () => {
  let releasePut
  const calls = stubFetch((url, o) => {
    if (o.method === 'PUT') {
      return new Promise((resolve) => { releasePut = () => resolve(res({ ...o.body ? JSON.parse(o.body) : {}, id: 'e1', status: 'draft' })) })
    }
    return res(rec())
  })
  store.encounters.edit('c1', 'e1', rec({ name: 'InFlight' }), {})
  const p1 = store.encounters.flush('c1', 'e1') // starts runFlush; saving=true is set synchronously
  const p2 = store.encounters.flush('c1', 'e1') // must early-return on the saving guard — no 2nd PUT
  // Let request() reach fetch (tokenProvider + bodyHash awaits) so the PUT is actually in flight.
  await new Promise((r) => setTimeout(r, 20))
  releasePut()
  await Promise.all([p1, p2])
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 1, 'the in-flight guard prevented a concurrent double-write')
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
})

test('a concurrent list() does not clobber a dirty edit — the edit still persists (lost-update regression)', async () => {
  const calls = stubFetch((url, o) => {
    if (o.method === 'PUT') return res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })
    return res([{ id: 'e1', name: 'ORIGINAL', status: 'draft' }]) // GET list
  })
  store.encounters.edit('c1', 'e1', rec({ name: 'EDITED' }), {})
  await store.encounters.list('c1') // backend ORIGINAL replaces the read cache — must NOT clobber the working copy
  await store.encounters.flush('c1', 'e1')
  const put = calls.find((c) => c.method === 'PUT')
  assert.equal(put.body.name, 'EDITED', 'the dirty working copy persisted, not the list-refreshed backend record')
})

test('get() serves the unsaved working copy while dirty (not a stale list refresh)', async () => {
  stubFetch((url, o) => (o.method === 'GET' && url.endsWith('/encounters')
    ? res([{ id: 'e1', name: 'ORIGINAL', status: 'draft' }])
    : res({ id: 'e1', name: 'ORIGINAL', status: 'draft' })))
  store.encounters.edit('c1', 'e1', rec({ name: 'EDITED' }), {})
  await store.encounters.list('c1') // refreshes cache with ORIGINAL
  const got = await store.encounters.get('c1', 'e1')
  assert.equal(got.name, 'EDITED', 'read-through prefers the unsaved working copy over the stale cache')
})

test('after a flush, get() returns the saved record (write-through), not a stale list refresh', async () => {
  stubFetch((url, o) => {
    if (o.method === 'PUT') return res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })
    return res([{ id: 'e1', name: 'ORIGINAL', status: 'draft' }]) // GET list
  })
  store.encounters.edit('c1', 'e1', rec({ name: 'EDITED' }), {})
  await store.encounters.list('c1') // clobbers slice with ORIGINAL
  await store.encounters.flush('c1', 'e1') // persists EDITED and writes it back into slice
  const got = await store.encounters.get('c1', 'e1') // dirty is now false → served from slice
  assert.equal(got.name, 'EDITED', 'the flushed record is written through, so get() is not stale post-flush')
})

test('an edit landing mid-flush is coalesced by the drain loop (newest wins, exactly 2 PUTs)', async () => {
  let putCount = 0
  let releaseFirst
  const calls = stubFetch((url, o) => {
    if (o.method !== 'PUT') return res(rec())
    putCount += 1
    if (putCount === 1) return new Promise((resolve) => { releaseFirst = () => resolve(res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })) })
    return res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })
  })
  store.encounters.edit('c1', 'e1', rec({ name: 'A' }), {})
  const p1 = store.encounters.flush('c1', 'e1') // PUT #1 (A) suspends in flight
  await new Promise((r) => setTimeout(r, 20)) // let PUT #1 reach the network
  store.encounters.edit('c1', 'e1', rec({ name: 'B' }), {}) // lands while #1 is in flight
  releaseFirst() // #1 resolves → drain loop re-iterates and PUTs B
  await p1
  const puts = calls.filter((c) => c.method === 'PUT')
  assert.equal(puts.length, 2, 'the in-flight edit was drained in one extra pass, not dropped or double-batched')
  assert.equal(puts.at(-1).body.name, 'B', 'the newest record wins')
})

test('cancel drops a pending edit without persisting (release/delete path)', async () => {
  const calls = echoPut()
  store.encounters.edit('c1', 'e1', rec({ name: 'Abandoned' }), {})
  assert.equal(flushState(encKey('c1', 'e1')), 'unsaved')
  store.encounters.cancel('c1', 'e1')
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
  await store.encounters.flush('c1', 'e1') // nothing pending → no write
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 0, 'cancel prevented the debounced flush')
})

test('chapters.edit flushes through the store to the chapters endpoint (rtd8b-2)', async () => {
  const calls = stubFetch((url, o) => res({ ...o.body ? JSON.parse(o.body) : {}, id: 'ch1' }))
  let saved = null
  store.chapters.edit('c1', 'ch1', { name: 'Ch', order: 0, party_level: 3 }, { onSaved: (u) => { saved = u } })
  assert.equal(flushState(chKey('c1', 'ch1')), 'unsaved')
  await store.chapters.flush('c1', 'ch1')
  assert.equal(flushState(chKey('c1', 'ch1')), 'saved')
  const put = calls.find((c) => c.method === 'PUT')
  assert.match(put.url, /\/chapters\/ch1$/)
  assert.equal(put.body.name, 'Ch')
  assert.equal(saved.name, 'Ch')
})

test('settings.edit flushes through and writes the settings cache (rtd8b-2)', async () => {
  const calls = stubFetch((url, o) => (o.method === 'PUT' ? res(JSON.parse(o.body)) : res({})))
  store.settings.edit('c1', { party_level: 4, party_size: 5 }, {})
  await store.settings.flush('c1')
  assert.equal(flushState(setKey('c1')), 'saved')
  assert.match(calls.find((c) => c.method === 'PUT').url, /\/settings$/)
  const got = await store.settings.get('c1') // served from the write-through cache — no extra GET
  assert.deepEqual(got, { party_level: 4, party_size: 5 })
  assert.equal(calls.filter((c) => c.method === 'GET').length, 0)
})

test('subscribeFlush notifies on state transitions', async () => {
  echoPut()
  let ticks = 0
  const un = subscribeFlush(() => { ticks++ })
  store.encounters.edit('c1', 'e1', rec(), {}) // → unsaved
  await store.encounters.flush('c1', 'e1') // → saving → saved
  un()
  assert.ok(ticks >= 2, `expected multiple notifications, got ${ticks}`)
})

test('flush() while a save is in flight waits for it to land (we5k.2.4 markKill)', async () => {
  let release
  const gate = new Promise((r) => (release = r))
  let puts = 0
  stubFetch(async (url, o) => {
    await gate
    puts++
    return res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })
  })
  store.encounters.edit('c1', 'e1', rec())
  const first = store.encounters.flush('c1', 'e1') // starts the PUT
  let waited = false
  const second = store.encounters.flush('c1', 'e1').then(() => (waited = true))
  await new Promise((r) => setTimeout(r, 0))
  assert.equal(waited, false, 'a second flush resolved before the in-flight PUT landed')
  release()
  await Promise.all([first, second])
  assert.equal(puts, 1)
  assert.equal(waited, true)
})

test('cancel waits for a save already in flight, so a delete after it cannot race the PUT (h1dc)', async () => {
  let release
  const order = []
  stubFetch((url, o) => {
    order.push(o.method)
    if (o.method === 'PUT') return new Promise((r) => { release = () => r(res({ ...JSON.parse(o.body), id: 'e1', status: 'draft' })) })
    return res(null, 204)
  })
  store.encounters.edit('c1', 'e1', rec({ name: 'Late' }), {})
  const inflight = store.encounters.flush('c1', 'e1')
  while (!release) await new Promise((r) => setTimeout(r, 1)) // the PUT is on the wire (body hashing is async)
  let settled = false
  const cancelled = store.encounters.cancel('c1', 'e1').then(() => { settled = true })
  await new Promise((r) => setImmediate(r))
  assert.equal(settled, false, 'cancel must not resolve while the PUT is in flight')
  release()
  await cancelled
  await inflight
  await store.encounters.remove('c1', 'e1')
  assert.deepEqual(order, ['PUT', 'DELETE'])
})

test('cancel with nothing in flight resolves at once and drops the pending edit', async () => {
  const calls = echoPut()
  store.encounters.edit('c1', 'e1', rec({ name: 'Dropped' }), {})
  await store.encounters.cancel('c1', 'e1')
  await store.encounters.flush('c1', 'e1')
  assert.equal(calls.filter((c) => c.method === 'PUT').length, 0)
  assert.equal(flushState(encKey('c1', 'e1')), 'saved')
})

// 94yz: Monster Lab's editor goes back when the server refuses a record, and only then.
test('whenSaved resolves with the save that has the edit, waits out a failure, and rejects a refusal', async () => {
  const realError = console.error
  console.error = () => {}
  try {
    let status = 503
    let error = 'name is required'
    stubFetch((url, o) => (status < 400 ? res({ ...JSON.parse(o.body), id: 'e1' }) : res({ error }, status)))
    const state = []
    const save = async (next, tag) => {
      status = next
      store.encounters.edit('c1', 'e1', rec({ name: tag }), {})
      store.encounters.whenSaved('c1', 'e1').then(() => state.push(`${tag} saved`), (e) => state.push(`${tag} ${e.status}`))
      await store.encounters.flush('c1', 'e1')
      await new Promise((r) => setTimeout(r))
    }
    await save(503, 'a')
    assert.deepEqual(state, [], 'may still be saved')
    await save(200, 'b')
    assert.deepEqual(state.splice(0), ['a saved', 'b saved'])
    await save(503, 'c')
    await save(413, 'd')
    assert.deepEqual(state.splice(0), ['c 413', 'd 413'])
    await save(400, 'e')
    await save(422, 'f')
    assert.deepEqual(state, [], 'about something else in the encounter')
    error = 'content[0]: lab_record must be an object'
    await save(400, 'g')
    assert.deepEqual(state.splice(0), ['e 400', 'f 400', 'g 400'])
    // A move in the sidebar saves its own copy, without the edit still pending.
    store.encounters.edit('c1', 'e1', rec({ name: 'moved' }), {})
    store.encounters.whenSaved('c1', 'e1').catch((e) => state.push(`moved ${e.status}`))
    status = 200
    await store.encounters.update('c1', 'e1', rec())
    await save(413, 'after the move')
    assert.deepEqual(state.splice(0), ['moved 413', 'after the move 413'])
    await save(503, 'h')
    // Push and release cancel the autosave and save it themselves.
    await store.encounters.cancel('c1', 'e1')
    status = 400
    await assert.rejects(store.encounters.update('c1', 'e1', rec()))
    await new Promise((r) => setTimeout(r))
    assert.deepEqual(state, [], 'the edit goes back to autosave, which will be refused')
    status = 200
    await store.encounters.update('c1', 'e1', rec())
    await new Promise((r) => setTimeout(r))
    assert.deepEqual(state, ['h saved'])
  } finally {
    console.error = realError
  }
})
