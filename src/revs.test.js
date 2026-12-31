import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, resetFlush, registerContext } from './store/store.js'
import { keyed } from './model.js'
import { MERGED } from './revs.js'

const realFetch = globalThis.fetch
afterEach(() => { resetFlush(); resetStore(); globalThis.fetch = realFetch })

const text = (id, body) => ({ id, type: 'markdown', markdown: { title: '', body } })
// A server that keeps one room and checks revs as the API does; `lose` drops the next answer.
function server(room) {
  const s = { room: { ...room, rev: 'r0' }, n: 0, puts: [], lose: false, play: {} }
  const save = (body) => { s.room = { ...s.room, ...body, rev: `r${++s.n}` } }
  s.theySave = save
  globalThis.fetch = async (url, { method, body }) => {
    const run = url.includes('/runs/')
    const view = () => ({ ...s.room, ...(run ? { run_id: 'r', ...s.play } : { module_id: 'm' }) })
    const answer = (o, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(o) })
    if (method === 'GET') return answer(/encounters$/.test(url) ? [view()] : view())
    const { rev, ...rest } = JSON.parse(body)
    s.puts.push({ run, rev, ...rest })
    if (rev && rev !== s.room.rev) return answer({ error: 'someone else', current: view() }, 409)
    if (run) s.play = { status: rest.status, variant: rest.variant, resolutions: rest.resolutions }
    else { const { status, variant, resolutions, found, rolled, points, closeout_notes, ...authored } = rest; save(authored) } // eslint-disable-line no-unused-vars
    if (s.lose) { s.lose = false; throw new TypeError('Failed to fetch') }
    return answer(view())
  }
  return s
}
const room = { id: 'e1', name: 'Hall', notes: '', content: [text('a', 'a'), text('b', 'b')] }
const open = async (cid = 'm') => keyed(await store.encounters.get(cid, 'e1'))
async function save(cid, rec) {
  let saved, error
  store.encounters.edit(cid, 'e1', rec, { onSaved: (s) => { saved = s }, onError: (e) => { error = e } })
  await store.encounters.flush(cid, 'e1')
  return { saved, error }
}

test('65f2k: each save sends the version it started from, and the next one starts from the last', async () => {
  const s = server(room)
  const rec = await open()
  await save('m', { ...rec, name: 'One' })
  await store.encounters.list('m') // the sidebar's re-read doesn't change what the page started from
  const { saved } = await save('m', { ...rec, name: 'Two' })
  assert.deepEqual(s.puts.map((p) => p.rev), ['r0', 'r1'])
  assert.equal(saved[MERGED], undefined)
})

test("65f2k: someone else's save meanwhile is merged, and what couldn't go in comes back", async () => {
  const s = server(room)
  const rec = await open()
  s.theySave({ notes: 'theirs', content: [text('a', 'their a'), text('b', 'b'), text('c', 'new')] })
  await store.encounters.list('m')
  const { saved, error } = await save('m', { ...rec, name: 'Mine', content: [text('a', 'my a'), text('b', 'my b')] })
  assert.equal(error, undefined)
  assert.deepEqual([s.room.name, s.room.notes, s.room.content.map((c) => c.markdown.body)], ['Mine', 'theirs', ['their a', 'my b', 'new']])
  assert.deepEqual(saved[MERGED].lost, [{ path: ['content', 'a', 'markdown', 'body'], mine: 'my a', saved: 'their a' }])
})

test("65f2k: in a run, the merge keeps the run's own play state", async () => {
  registerContext('r', { moduleId: 'm', runId: 'r' })
  const s = server(room)
  s.play = { status: 'executing', variant: 'v1' }
  const rec = await open('r')
  s.theySave({ notes: 'theirs' })
  const { saved, error } = await save('r', { ...rec, name: 'Mine' })
  assert.equal(error, undefined)
  assert.deepEqual([s.room.name, s.room.notes, s.play.status, s.play.variant], ['Mine', 'theirs', 'executing', 'v1'])
  assert.deepEqual(saved[MERGED].lost, [])
})

test("65f2k: a save of ours whose answer was lost isn't someone else's change", async () => {
  const s = server(room)
  const error = console.error
  console.error = () => {}
  try {
    const rec = await open()
    s.lose = true
    assert.ok((await save('m', { ...rec, name: 'One' })).error)
    const { saved } = await save('m', { ...rec, name: 'Two' })
    assert.deepEqual([s.room.name, saved[MERGED]], ['Two', undefined])
  } finally {
    console.error = error
  }
})
