import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, guardUnload, onLeave, flushState, setKey } from './store.js'
import { localStore, resetLocalStore } from './localStore.js'
import { setAnon } from '../api/anon.js'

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
