import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore } from '../store/store.js'

// dy0a: once the encounter header has scrolled fully under the app head, a strip with
// the encounter's name pins there; scrolling back up removes it; tapping it scrolls home.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
  document.documentElement.style.removeProperty('--app-head-h')
})
const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })
const enc = { id: 'e1', name: 'Goblin ambush', status: 'prepared', room_type: 'combat', content: [], exits: [] }

test('EncounterEditor (dy0a): the strip shows once the header is under the app head, and taps back to it', async () => {
  globalThis.fetch = async (url) => (String(url).endsWith('/encounters/e1') ? res(enc) : res(String(url).endsWith('/encounters') || String(url).endsWith('/chapters') ? [] : {}))
  const { container } = render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByDisplayValue('Goblin ambush')
  const header = container.querySelector('.editor-header')
  let bottom = 300
  header.getBoundingClientRect = () => ({ bottom, top: bottom - 240 })
  let scrolled = false
  header.scrollIntoView = () => { scrolled = true }
  document.documentElement.style.setProperty('--app-head-h', '107px')

  act(() => { fireEvent.scroll(window) })
  assert.equal(screen.queryByTestId('editor-strip'), null) // header still on screen

  bottom = 100 // under the 107px app head
  act(() => { fireEvent.scroll(window) })
  const strip = screen.getByTestId('editor-strip')
  assert.match(strip.textContent, /Goblin ambush/)
  assert.match(strip.textContent, /back to the encounter header/) // the name and the threat stay in its accessible name
  fireEvent.click(strip)
  assert.ok(scrolled)
  assert.equal(document.activeElement, screen.getByLabelText('encounter name')) // focus lands in the header

  bottom = 300
  act(() => { fireEvent.scroll(window) })
  assert.equal(screen.queryByTestId('editor-strip'), null)
})

test('EncounterEditor (dy0a): a resize re-checks, so a page already scrolled shows the strip without a scroll', async () => {
  globalThis.fetch = async (url) => (String(url).endsWith('/encounters/e1') ? res(enc) : res(String(url).endsWith('/encounters') || String(url).endsWith('/chapters') ? [] : {}))
  const { container } = render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByDisplayValue('Goblin ambush')
  container.querySelector('.editor-header').getBoundingClientRect = () => ({ bottom: -20, top: -260 })
  act(() => { fireEvent(window, new window.Event('resize')) })
  assert.ok(screen.getByTestId('editor-strip'))
})
