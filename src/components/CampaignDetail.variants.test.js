import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import CampaignDetail from './CampaignDetail.jsx'
import { resetStore, registerContext } from '../store/store.js'

// gql1.4.1 + Design's #215 nits: the run's "play every encounter as" select shows
// the shared pick, and its note reports what saved, including a failed save.
registerContext('r1', { moduleId: 'm1', runId: 'r1' })
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const vs = (p) => [{ id: `${p}lo`, name: 'Subtier 1-2', default: true }, { id: `${p}hi`, name: 'Subtier 3-4' }]
const encs = [
  { id: 'e1', name: 'A1', status: 'prepared', variants: vs('a') },
  { id: 'e2', name: 'A2', status: 'prepared', variants: vs('b') },
]

function stub(failId) {
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'PUT') {
      const id = u.slice(u.lastIndexOf('/') + 1)
      puts.push([u, JSON.parse(init.body).variant])
      if (id === failId) return res({ error: 'boom' }, 500)
      return res({ ...encs.find((e) => e.id === id), ...JSON.parse(init.body) })
    }
    if (u.endsWith('/encounters')) return res(encs)
    if (u.endsWith('/chapters')) return res([])
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res({})
  }
  return puts
}

const mount = (props = {}) =>
  render(<CampaignDetail campaign={{ id: 'r1', kind: 'run', name: 'Run' }} onCampaignChange={() => {}} onClose={() => {}} {...props} />)

test('run: every encounter plays the default, so the select shows it; picking saves each and says so', async () => {
  const puts = stub()
  mount()
  const sel = await screen.findByRole('combobox', { name: 'variant for every encounter' })
  await waitFor(() => assert.equal(sel.value, 'Subtier 1-2'))
  fireEvent.change(sel, { target: { value: 'Subtier 3-4' } })
  await waitFor(() => assert.equal(screen.getByTestId('variant-all-note').textContent, 'Subtier 3-4: 2 encounters changed.'))
  assert.equal(screen.getByTestId('settings-saved').textContent, 'Saved')
  assert.deepEqual(puts.filter(([u]) => u.includes('/runs/')).map(([, v]) => v).sort(), ['ahi', 'bhi'])
  assert.equal(sel.value, 'Subtier 3-4')
})

test('run: a failed save shows in the note, not "changed"', async () => {
  stub('e2')
  const errors = []
  mount({ onSaveError: (what) => errors.push(what) })
  const sel = await screen.findByRole('combobox', { name: 'variant for every encounter' })
  await waitFor(() => assert.equal(sel.value, 'Subtier 1-2'))
  fireEvent.change(sel, { target: { value: 'Subtier 3-4' } })
  const note = () => screen.getByTestId('variant-all-note')
  await waitFor(() => assert.equal(note().textContent, 'Subtier 3-4: 1 of 2 encounters saved; 1 failed to save.'))
  assert.equal(screen.getByTestId('settings-saved').textContent, 'Save failed') // not "Saved" beside the failure
  assert.equal(note().className, 'error')
  assert.deepEqual(errors, ['encounter “A2”'])
})
