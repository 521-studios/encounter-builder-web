import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore, registerContext } from '../store/store.js'
import { setAnon } from '../api/anon.js'

// gql1.6: a run's subsystem tally saves with the encounter, keyed by the row id.
registerContext('c1', { moduleId: 'c1', runId: 'c1' })
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const enc = {
  id: 'e1', name: 'A1', status: 'executing', room_type: 'social', exits: [], points: { s1: 2 },
  content: [{ id: 's1', type: 'subsystem', subsystem: { name: 'Chase', thresholds: [{ points: 3, text: 'caught' }] } }],
}

test('EncounterEditor: the subsystem tally reads from the run and saves on change', async () => {
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/encounters/e1') && init.method === 'PUT') {
      puts.push(JSON.parse(init.body))
      return res({ ...enc, ...JSON.parse(init.body) })
    }
    if (u.endsWith('/encounters/e1')) return res(enc)
    if (u.endsWith('/encounters')) return res([enc])
    if (u.endsWith('/chapters')) return res([])
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res({})
  }
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Encounter' }))
  assert.equal((await screen.findByLabelText('Chase points')).value, '2')
  assert.equal(document.querySelectorAll('#subsystem-kinds option').length, 6) // the kind suggestions, once
  fireEvent.click(screen.getByRole('button', { name: 'one point more' }))
  await waitFor(() => assert.deepEqual(puts.at(-1)?.points, { s1: 3 }), { timeout: 4000 })
  assert.ok(screen.getByRole('cell', { name: 'caught (reached)' }))
})
