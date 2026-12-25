import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, guardUnload, flushState, setKey, encKey } from './store.js'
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

test('with no sign-in, closing writes to localStorage without asking, unless a write had failed', async (t) => {
  setAnon(true)
  const { id } = localStore.encounters.create({ name: 'Old' })
  store.encounters.edit('anon', id, { id, name: 'New' })
  assert.equal(close(), 'closed')
  assert.equal(localStore.encounters.get(id).name, 'New') // already there, before any await
  await settle()

  console.error = () => {}
  const full = t.mock.method(localStore.encounters, 'update', () => { throw new Error('quota') })
  store.encounters.edit('anon', id, { id, name: 'Newer' })
  show('hidden')
  await settle()
  assert.equal(flushState(encKey('anon', id)), 'error')
  assert.equal(close(), 'asked')
  full.mock.restore()
})
