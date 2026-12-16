import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore } from '../store/store.js'

// ztiq: a one-off (no chapters, no dungeon field) hides the room tools until asked;
// once shown they stay, even after the GM clears the field that was using them.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})

const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })
const oneOff = { id: 'e1', name: 'Goblin ambush', status: 'prepared', room_type: 'combat', content: [], exits: [] }
const nightly = { ...oneOff, id: 'e2', repeats: 'once per night' }

const serve = (enc) => async (url) => {
  const u = String(url)
  if (u.endsWith(`/encounters/${enc.id}`)) return res(enc)
  if (u.endsWith('/encounters')) return res([enc])
  if (u.endsWith('/chapters')) return res([])
  return res({})
}

test('EncounterEditor: a one-off hides room tools until asked', async () => {
  globalThis.fetch = serve(oneOff)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByTestId('show-room-tools')
  assert.equal(screen.queryByRole('tab', { name: 'Exits' }), null)
  assert.equal(screen.queryByLabelText('repeats'), null)

  fireEvent.click(screen.getByTestId('show-room-tools'))
  assert.ok(screen.getByRole('tab', { name: 'Exits' }))
  assert.ok(screen.getByLabelText('repeats'))
})

test('EncounterEditor: clearing the only room field in use keeps the room tools', async () => {
  globalThis.fetch = serve(nightly)
  render(<EncounterEditor campaignId="c1" encounterId="e2" onClose={() => {}} />)
  const repeats = await screen.findByLabelText('repeats')
  await waitFor(() => assert.ok(screen.getByRole('tab', { name: 'Exits' })))
  fireEvent.change(repeats, { target: { value: '' } })
  assert.ok(screen.queryByLabelText('repeats'), 'the field must not vanish mid-edit')
  assert.ok(screen.queryByRole('tab', { name: 'Exits' }))
})
