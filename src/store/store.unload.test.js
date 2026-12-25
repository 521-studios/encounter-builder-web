import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, guardUnload, onLeave, savedAll, flushState, holdUnsaved, anyHeld, setKey } from './store.js'
import { localStore, resetLocalStore } from './localStore.js'
import { setAnon } from '../api/anon.js'
import { api } from '../api/client.js'
import { uploadMapImage } from '../api/mapUpload.js'

// byy2: an edit made just before the tab is hidden or closed is saved, or asked about.
const realFetch = globalThis.fetch
const realError = console.error
let win
let puts
beforeEach(() => {
  puts = []
  globalThis.fetch = async (url, init) => (puts.push(url), { ok: true, status: 200, text: async () => init.body })
  win = new EventTarget()
  win.document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  guardUnload(win)
})
afterEach(() => {
  resetStore()
  resetLocalStore()
  setAnon(false)
  globalThis.fetch = realFetch
  console.error = realError
})
const close = () => {
  const e = new Event('beforeunload', { cancelable: true })
  win.dispatchEvent(e)
  return e.defaultPrevented ? 'asked' : 'closed'
}
const show = (state) => {
  win.document.visibilityState = state
  win.document.dispatchEvent(new Event('visibilitychange'))
}
const settle = () => new Promise((r) => setTimeout(r, 30)) // well inside the 800 ms debounce

test('hiding the tab saves every pending edit at once; showing it does not', async () => {
  store.settings.edit('c1', { party_level: 3 })
  store.chapters.edit('c1', 'ch1', { name: 'One' })
  show('visible')
  await settle()
  assert.equal(puts.length, 0)
  show('hidden')
  await settle()
  assert.equal(puts.length, 2)
  assert.equal(flushState(setKey('c1')), 'saved')
})

test('closing with an unsaved edit asks and saves it meanwhile; once saved it just closes', async () => {
  assert.equal(close(), 'closed')
  store.settings.edit('c1', { party_level: 3 })
  assert.equal(close(), 'asked')
  assert.equal(close(), 'asked') // that save is still on its way
  await settle()
  assert.equal(puts.length, 1)
  assert.equal(close(), 'closed')
})

test('closing after a failed save asks, and tries again', async () => {
  console.error = () => {}
  const ok = globalThis.fetch
  globalThis.fetch = async () => { throw new Error('offline') }
  store.settings.edit('c1', { party_level: 3 })
  show('hidden')
  await settle()
  assert.equal(flushState(setKey('c1')), 'error')
  globalThis.fetch = ok
  assert.equal(close(), 'asked')
  await settle()
  assert.equal(flushState(setKey('c1')), 'saved')
})

test('a release or push save (outside autosave) asks while it is on its way', async () => {
  let land
  globalThis.fetch = () => new Promise((r) => (land = r))
  const saving = store.encounters.update('c1', 'e1', { name: 'A' })
  await settle()
  assert.equal(close(), 'asked')
  land({ ok: true, status: 200, text: async () => '{}' })
  await saving
  assert.equal(close(), 'closed')
})

test('a component holding edits back hands them over when the page is left, until it is gone', async () => {
  const off = onLeave(() => store.settings.edit('c1', { party_level: 3 }))
  assert.equal(close(), 'asked')
  await settle()
  assert.equal(puts.length, 1)
  off()
  assert.equal(close(), 'closed')
})

test('with no sign-in, closing writes every edit to localStorage without asking', async () => {
  setAnon(true)
  const { id } = localStore.encounters.create({ name: 'Old' })
  const ch = localStore.chapters.create({ name: 'Old' })
  store.encounters.edit('anon', id, { id, name: 'New' })
  store.chapters.edit('anon', ch.id, { name: 'New' })
  store.settings.edit('anon', { party_level: 7 })
  assert.equal(close(), 'closed')
  // Already there, before any await.
  const stored = JSON.parse(localStorage.getItem('eb:anon:v1'))
  assert.equal(stored.encounters[id].name, 'New')
  assert.equal(stored.chapters[ch.id].name, 'New')
  assert.match(JSON.stringify(stored.settings), /"party_level":7/)
  await settle()
})

test('with no sign-in and storage full, closing asks, until a write gets through', async (t) => {
  setAnon(true)
  const { id } = localStore.encounters.create({ name: 'Old' })
  const full = t.mock.method(Object.getPrototypeOf(localStorage), 'setItem', () => { throw new Error('QuotaExceededError') })
  store.encounters.edit('anon', id, { id, name: 'New' })
  assert.equal(close(), 'asked')
  await settle()
  assert.equal(close(), 'asked')
  full.mock.restore()
  store.encounters.edit('anon', id, { id, name: 'Newer' })
  assert.equal(close(), 'closed')
  await settle()
})

test('savedAll waits for a save already on its way, and says so when one fails or hangs', async () => {
  const pending = []
  globalThis.fetch = () => new Promise((ok, no) => pending.push({ ok: () => ok({ ok: true, status: 200, text: async () => '{}' }), no }))
  store.settings.edit('c1', { party_level: 3 })
  show('hidden')
  await settle()
  let done
  const all = savedAll().then((r) => (done = r))
  await settle()
  assert.equal(done, undefined)
  pending[0].ok()
  assert.equal(await all, true)

  console.error = () => {}
  store.settings.edit('c1', { party_level: 4 })
  const failing = savedAll()
  await settle()
  pending[1].no(new Error('offline'))
  assert.equal(await failing, false)
  assert.equal(await savedAll(20), false) // the retry never answers
  pending[2].ok()
  await settle()
})

test('loading asks nothing; a map image upload asks until it is done', async () => {
  let answer
  globalThis.fetch = () => new Promise((r) => (answer = r))
  const loading = api.me()
  await settle()
  assert.equal(close(), 'closed')
  answer({ ok: true, status: 200, text: async () => '{}' })
  await loading

  const uploading = uploadMapImage('c1', 'ch1', new File(['x'], 'm.png', { type: 'image/png' }), {
    measure: async () => ({ width: 1, height: 1 }),
    requestImpl: async () => ({ key: 'k', url: 'https://s3.test/', fields: {} }),
    fetchImpl: () => new Promise((r) => (answer = r)),
  })
  await settle()
  assert.equal(close(), 'asked')
  answer({ ok: true })
  await uploading
  assert.equal(close(), 'closed')
})

test('chapter text and map edits made before either is saved both land; a cleared party stays cleared', async () => {
  const bodies = []
  globalThis.fetch = async (url, init) => (bodies.push(JSON.parse(init.body)), { ok: true, status: 200, text: async () => init.body })
  store.chapters.edit('c1', 'ch1', { name: 'A', party_level: 5, map_positions: { a: { x: 1, y: 2 } }, map_image: null })
  store.chapters.edit('c1', 'ch1', { name: 'B', source: { name: 'Book', page: 3 } })
  await store.chapters.flush('c1', 'ch1')
  assert.deepEqual(bodies[0], { map_positions: { a: { x: 1, y: 2 } }, map_image: null, name: 'B', source: { name: 'Book', page: 3 } })
  store.chapters.edit('c1', 'ch1', { name: 'C' })
  await store.chapters.flush('c1', 'ch1')
  assert.deepEqual(bodies[1], { name: 'C' }) // saved: nothing to carry
})

test('with no sign-in, a chapter rename keeps its saved map; a cleared party stays cleared', () => {
  const map = { map_positions: { a: { x: 1, y: 2 } }, map_image: null }
  const { id } = localStore.chapters.create({ name: 'A', party_level: 5, ...map })
  assert.deepEqual(localStore.chapters.update(id, { name: 'B' }), { id, name: 'B', ...map })
})

test('once the GM agrees to lose a stuck save, closing does not ask again', async () => {
  let land
  globalThis.fetch = () => new Promise((r) => (land = r))
  const stuck = store.encounters.update('c1', 'e1', { name: 'A' })
  await settle()
  assert.equal(close(), 'asked')
  resetStore()
  assert.equal(close(), 'closed')
  land({ ok: true, status: 200, text: async () => '{}' })
  await stuck
  const next = store.encounters.update('c1', 'e1', { name: 'B' })
  assert.equal(close(), 'asked') // the late answer didn't throw the count off
  await settle()
  land({ ok: true, status: 200, text: async () => '{}' })
  await next
})

// 94yz: a change Monster Lab is still working out isn't in the store, but closing loses it.
test('a change held outside the store asks before closing, signed in or not', async () => {
  for (const anon of [false, true]) {
    setAnon(anon)
    const release = holdUnsaved()
    assert.equal(close(), 'asked')
    assert.equal(await savedAll(10), false)
    release()
    assert.equal(anyHeld(), false)
    assert.equal(close(), 'closed')
  }
})
