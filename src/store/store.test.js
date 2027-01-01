import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, registerContext } from './store.js'
import { resetLocalStore } from './localStore.js'
import { setAnon } from '../api/anon.js'

const realFetch = globalThis.fetch

afterEach(() => {
  resetStore()
  resetLocalStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

// Stub global fetch (the api backend routes through client.js request()). Records
// each call; `handler(url, opts)` returns the fake Response.
function stubFetch(handler) {
  const calls = []
  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: opts.body })
    return handler(url, opts)
  }
  return calls
}
registerContext('r1', { moduleId: 'm1', runId: 'r1' }) // play actions need a run
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })

test('api backend: get is read-through — second get is served from cache (one fetch)', async () => {
  const rec = { id: 'e1', name: 'Fetched', status: 'draft' }
  const calls = stubFetch(() => res(rec))
  const a = await store.encounters.get('c1', 'e1')
  const b = await store.encounters.get('c1', 'e1')
  assert.equal(a.name, 'Fetched')
  assert.equal(b.name, 'Fetched')
  assert.equal(calls.length, 1, 'second get hits the cache, not the network')
})

test('api backend: update writes through — the cache reflects the saved record (no re-fetch)', async () => {
  let current = { id: 'e1', name: 'Old', status: 'draft' }
  const calls = stubFetch((url, o) => {
    if (o.method === 'PUT') { current = { ...JSON.parse(o.body), id: 'e1', status: 'draft' }; return res(current) }
    return res(current) // GET
  })
  await store.encounters.get('c1', 'e1') // caches Old (fetch #1)
  const updated = await store.encounters.update('c1', 'e1', { name: 'New' }) // PUT (fetch #2)
  assert.equal(updated.name, 'New')
  const cached = await store.encounters.get('c1', 'e1') // from cache
  assert.equal(cached.name, 'New')
  assert.equal(calls.filter((c) => c.method === 'GET').length, 1, 'only the initial GET hit the network')
})

test('api backend: list refreshes the cache, so a following get needs no fetch', async () => {
  const calls = stubFetch(() => res([{ id: 'e1', name: 'A', status: 'draft' }, { id: 'e2', name: 'B', status: 'draft' }]))
  const arr = await store.encounters.list('c1')
  assert.deepEqual(arr.map((e) => e.name), ['A', 'B'])
  const before = calls.length
  const e2 = await store.encounters.get('c1', 'e2')
  assert.equal(e2.name, 'B')
  assert.equal(calls.length, before, 'get after list is served from the populated cache')
})

test('api backend: remove drops the record from the cache', async () => {
  let rec = { id: 'e1', name: 'Doomed', status: 'draft' }
  const calls = stubFetch((url, o) => (o.method === 'DELETE' ? res(null, 204) : res(rec)))
  await store.encounters.get('c1', 'e1') // cache it (GET #1)
  await store.encounters.remove('c1', 'e1') // DELETE, drops from cache
  await store.encounters.get('c1', 'e1') // must re-fetch (GET #2)
  assert.equal(calls.filter((c) => c.method === 'GET').length, 2)
})

test('api backend: release writes through — the cache reflects the released status', async () => {
  const calls = stubFetch((url, o) => {
    if (o.method === 'POST') return res({ id: 'e1', name: 'A', status: 'released' })
    return res({ id: 'e1', name: 'A', status: 'draft' }) // GET
  })
  await store.encounters.get('r1', 'e1') // caches draft (GET #1)
  const released = await store.encounters.release('r1', 'e1') // POST /release
  assert.equal(released.status, 'released')
  const cached = await store.encounters.get('r1', 'e1') // from cache
  assert.equal(cached.status, 'released')
  assert.equal(calls.filter((c) => c.method === 'GET').length, 1, 'release updated the cache — no re-fetch')
})

test('api backend: release threads force=true onto the query string (rvd4 gate override)', async () => {
  const calls = stubFetch(() => res({ id: 'e1', name: 'A', status: 'released' }))
  await store.encounters.release('r1', 'e1', { force: true })
  const post = calls.find((c) => c.method === 'POST')
  assert.ok(post.url.endsWith('/e1/release?force=true'), `forced release URL = ${post.url}`)

  calls.length = 0
  await store.encounters.release('r1', 'e1') // default: no force → no query string
  const plain = calls.find((c) => c.method === 'POST')
  assert.ok(plain.url.endsWith('/e1/release'), `plain release URL = ${plain.url}`)
})

test('api backend: list evicts a since-deleted record (map is replaced, not merged)', async () => {
  let listing = [{ id: 'e1', name: 'A', status: 'draft' }, { id: 'e2', name: 'B', status: 'draft' }]
  const calls = stubFetch((url, o) => {
    if (o.method === 'GET' && url.endsWith('/encounters')) return res(listing)
    return res({ id: 'e1', name: 'A', status: 'draft' }) // single GET
  })
  await store.encounters.list('c1') // caches e1, e2
  listing = [{ id: 'e2', name: 'B', status: 'draft' }] // e1 deleted server-side
  await store.encounters.list('c1') // cache map REPLACED → e1 gone
  const before = calls.length
  await store.encounters.get('c1', 'e1') // must re-fetch, not serve a stale cached e1
  assert.equal(calls.length, before + 1, 'a since-deleted record does not linger in the cache')
})

test('cache is isolated per campaign (c1 record is not served for c2)', async () => {
  const calls = stubFetch((url) => res({ id: 'e1', name: url.includes('/c1/') ? 'from-c1' : 'from-c2', status: 'draft' }))
  const a = await store.encounters.get('c1', 'e1') // caches under c1
  const b = await store.encounters.get('c2', 'e1') // different campaign → own fetch
  assert.equal(a.name, 'from-c1')
  assert.equal(b.name, 'from-c2')
  assert.equal(calls.length, 2, 'c2 did not get served c1s cached record')
})

test('anon: the store routes to the local backend (no network)', async () => {
  setAnon(true)
  // No fetch stub — a network call would throw, proving the local path is taken.
  const created = await store.encounters.create('local', { name: 'Anon' })
  assert.ok(created.id)
  const got = await store.encounters.get('local', created.id)
  assert.equal(got.name, 'Anon')
  const list = await store.encounters.list('local')
  assert.deepEqual(list.map((e) => e.name), ['Anon'])
})

test('anon: every store method returns a thenable (callers do .then on the local backend)', async () => {
  setAnon(true)
  // The local backend returns sync values; the store must still hand back a
  // Promise so `chapters.list(cid).then(...)` etc. don't throw. Regression guard.
  const ch = await store.chapters.create('local', { name: 'Ch' })
  for (const pr of [
    store.encounters.list('local'),
    store.chapters.list('local'),
    store.chapters.update('local', ch.id, { name: 'Ch2' }),
    store.settings.get('local'),
    store.settings.put('local', { party_level: 1 }),
  ]) {
    assert.equal(typeof pr.then, 'function', 'store method returned a non-thenable in anon mode')
    await pr
  }
})

test('settings: get is read-through, put writes through', async () => {
  let saved = {}
  const calls = stubFetch((url, o) => {
    if (o.method === 'PUT') { saved = JSON.parse(o.body); return res(saved) }
    return res(saved) // GET
  })
  await store.settings.get('c1') // fetch #1, caches {}
  const put = await store.settings.put('c1', { party_level: 5 })
  assert.deepEqual(put, { party_level: 5 })
  const got = await store.settings.get('c1') // from cache
  assert.deepEqual(got, { party_level: 5 })
  assert.equal(calls.filter((c) => c.method === 'GET').length, 1)
})

// oxgu.2: a run reads its merged encounters from /runs, saves content to the module
// then play state to the run, and sends release/push/kills/delete to the run;
// chapters, settings and create always go to the module.
test('run context: paths split between the module and the run', async () => {
  registerContext('run:R1', { moduleId: 'M1', runId: 'R1' })
  const calls = stubFetch((url, o) => res(o.method === 'GET' && /(encounters|chapters)$/.test(url) ? [] : { id: 'e1', name: 'x' }))
  const path = (c) => `${c.method} ${new URL(c.url, 'http://x').pathname}`
  await store.encounters.list('run:R1')
  await store.encounters.update('run:R1', 'e1', { name: 'x' })
  await store.encounters.create('run:R1', { name: 'y' })
  await store.encounters.release('run:R1', 'e1', {})
  await store.encounters.markKill('run:R1', 'e1', 'k', true)
  await store.encounters.remove('run:R1', 'e1')
  await store.chapters.list('run:R1')
  await store.settings.get('run:R1')
  assert.deepEqual(calls.map(path), [
    'GET /api/app/runs/R1/encounters',
    'PUT /api/app/modules/M1/encounters/e1',
    'PUT /api/app/runs/R1/encounters/e1',
    'POST /api/app/modules/M1/encounters',
    'POST /api/app/runs/R1/encounters/e1/release',
    'POST /api/app/runs/R1/encounters/e1/kills',
    'DELETE /api/app/runs/R1/encounters/e1',
    'GET /api/app/modules/M1/chapters',
    'GET /api/app/modules/M1/settings',
  ])
})

// ribnv: the kill's answer can be seconds old, as it waits on Let's Roll.
test('markKill keeps an edit saved while it waited, and a later toggle that answered first', async () => {
  let kill = { killed: true, at: '2026-12-29T16:00:00.5Z' }
  stubFetch((url) => (url.endsWith('/kills') ? res({ id: 'e1', name: 'before the edit', kills: { a: kill } }) : res({ id: 'e1', name: 'edited', kills: { b: { killed: true } } })))
  await store.encounters.markKill('r1', 'e1', 'a', true) // not cached yet: the next get fetches it whole
  assert.equal((await store.encounters.get('r1', 'e1')).name, 'edited')
  await store.encounters.markKill('r1', 'e1', 'a', true)
  assert.deepEqual(await store.encounters.get('r1', 'e1'), { id: 'e1', name: 'edited', kills: { a: kill, b: { killed: true } } })
  const later = (kill = { killed: false, at: '2026-12-29T16:00:02Z' })
  await store.encounters.markKill('r1', 'e1', 'a', false)
  kill = { killed: true, at: '2026-12-29T16:00:01Z' }
  await store.encounters.markKill('r1', 'e1', 'a', true)
  assert.deepEqual((await store.encounters.get('r1', 'e1')).kills.a, later)
})

test('module context: one PUT to the module; play actions refuse without a run', async () => {
  registerContext('module:M2', { moduleId: 'M2' })
  const calls = stubFetch(() => res({ id: 'e1' }))
  await store.encounters.update('module:M2', 'e1', { name: 'x' })
  assert.deepEqual(calls.map((c) => `${c.method} ${new URL(c.url, 'http://x').pathname}`), ['PUT /api/app/modules/M2/encounters/e1'])
  await assert.rejects(store.encounters.release('module:M2', 'e1', {}), /needs a run/)
})

// gql1.8: the module's save adds a gear line for a new loadout item. The run must be
// sent the module's content as saved (this edit's own rows kept, for their play
// state), or the run sees an authored change it didn't make and answers 400.
test('run context: the run save carries the gear lines the module save added', async () => {
  registerContext('run:R3', { moduleId: 'M3', runId: 'R3' })
  const m = { id: 'm', type: 'monster', monster: { ref: { game_id: 'g' }, loadout: [{ ref: { game_id: 'potion' }, qty: 1 }] } }
  const p = { id: 'p', type: 'pool', pool: { name: 'loot' } }
  const t = { id: 't', type: 'treasure', treasure: { ref: { game_id: 'sword' }, qty: 1, state: 'looted' } }
  const gear = { id: 'g1', type: 'treasure', treasure: { ref: { game_id: 'potion' }, qty: 1, from_creature: 'm:1' } }
  const tAuthored = { ...t, treasure: { ref: { game_id: 'sword' }, qty: 1 } } // the module drops play state
  const calls = stubFetch((url, o) => res(url.includes('/modules/') ? { id: 'e1', content: [m, gear, p, tAuthored] } : JSON.parse(o.body)))
  await store.encounters.update('run:R3', 'e1', { name: 'x', content: [m, p, t] })
  const runBody = JSON.parse(calls[1].body)
  assert.deepEqual(runBody.content.map((c) => c.id), ['m', 'g1', 'p', 't'], 'the gear line, where the module put it')
  assert.equal(runBody.content[3].treasure.state, 'looted', "this edit's own rows keep their play state")
})

test('65f2k: a fresh get shows what someone else saved, and falls back to the cached room', async () => {
  let answer = () => res({ id: 'e1', name: 'Mine' })
  stubFetch(() => answer())
  await store.encounters.get('c1', 'e1')
  const fresh = () => store.encounters.get('c1', 'e1', { fresh: true }).then((e) => e.name)
  answer = () => res({ id: 'e1', name: 'Theirs' })
  assert.equal(await fresh(), 'Theirs')
  assert.equal((await store.encounters.get('c1', 'e1')).name, 'Theirs', 'and it is cached')
  answer = () => { throw new TypeError('Failed to fetch') }
  assert.equal(await fresh(), 'Theirs', 'offline')
  answer = () => res({ error: 'down' }, 503)
  assert.equal(await fresh(), 'Theirs', 'the API is down')
  answer = () => new Promise(() => {})
  assert.equal(await fresh(), 'Theirs', 'a slow answer')
  let older
  answer = () => new Promise((r) => { older = r })
  const opening = fresh()
  while (!older) await new Promise((r) => setTimeout(r)) // asked before the save
  answer = () => res({ id: 'e1', name: 'Saved since' })
  await store.encounters.update('c1', 'e1', { name: 'Saved since' })
  older(res({ id: 'e1', name: 'Theirs' }))
  assert.equal(await opening, 'Saved since', 'an answer from before a save')
  answer = () => res({ error: 'encounter not found' }, 404)
  await assert.rejects(fresh(), { status: 404 })
})
