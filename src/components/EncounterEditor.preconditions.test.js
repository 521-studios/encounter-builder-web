import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore } from '../store/store.js'
import { setAnon } from '../api/anon.js'

// d886: a gated encounter shows "Gated: after X" in its header, and X opens that
// encounter (click name → detail).
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const a11 = { id: 'a11', name: 'A11 Blood of Belcorra', status: 'prepared', content: [], exits: [] }
const a25 = { id: 'a25', name: 'A25 Gauntlight Cupola', status: 'prepared', room_type: 'combat', content: [], exits: [], preconditions: [{ after_encounter_id: 'a11', note: 'after the haunt is defeated' }], repeats: 'once per night' }

test('EncounterEditor: a precondition shows the Gated badge, and its name opens that encounter', async () => {
  setAnon(false)
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/encounters/a25')) return res(a25)
    if (u.endsWith('/encounters')) return res([a11, a25])
    if (u.endsWith('/chapters')) return res([])
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res({})
  }
  const opened = []
  render(<EncounterEditor campaignId="c1" encounterId="a25" onClose={() => {}} onOpenEncounter={(id) => opened.push(id)} />)
  const badge = await screen.findByTestId('gated-badge')
  assert.match(badge.textContent, /Gated: after A11 Blood of Belcorra/)
  fireEvent.click(screen.getByRole('button', { name: 'A11 Blood of Belcorra' }))
  assert.deepEqual(opened, ['a11'])
  assert.equal(screen.getByLabelText('repeats').value, 'once per night')
  assert.equal(screen.getByLabelText('precondition note').value, 'after the haunt is defeated')
})
