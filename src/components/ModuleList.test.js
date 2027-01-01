import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import ModuleList from './ModuleList.jsx'
import { setTokenProvider } from '../api/token.js'

// oxgu.2: the signed-in landing page needs no lets-roll game. Create opens the new
// module; "Run this module" creates a run and opens it.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })

function stub({ modules = [], runs = [] } = {}) {
  setTokenProvider(async () => 't')
  const calls = []
  globalThis.fetch = async (url, init = {}) => {
    const m = init.method || 'GET'
    calls.push(`${m} ${url}${init.body ? ` ${init.body}` : ''}`)
    if (url === '/api/app/modules' && m === 'POST') return res({ id: 'M9', name: JSON.parse(init.body).name }, 201)
    if (url === '/api/app/runs' && m === 'POST') return res({ id: 'R9', module_id: 'M1', name: 'Curse' }, 201)
    if (url === '/api/app/modules') return res(modules)
    if (url === '/api/app/runs') return res(runs)
    return res({ error: 'nope' }, 404)
  }
  return calls
}

test('ModuleList: Create module makes an untitled one and opens it to be named (b5vd)', async () => {
  const calls = stub()
  const opened = []
  render(<ModuleList onOpen={(...args) => opened.push(args)} />)
  await screen.findByText(/No modules yet/)
  fireEvent.click(screen.getByRole('button', { name: 'Create module' }))
  await waitFor(() => assert.equal(opened.length, 1))
  assert.deepEqual(opened[0], [{ id: 'module:M9', kind: 'module', name: 'Untitled module', moduleId: 'M9', source: null, access: 'owner', ownerName: '', via: '', open: null, othersWork: [], credits: [], adaptedFrom: [] }, { fresh: true }])
  assert.ok(calls.includes('POST /api/app/modules {"name":"Untitled module"}'))
})

test('ModuleList: Run this module creates a run of it and opens the run', async () => {
  const calls = stub({ modules: [{ id: 'M1', name: 'Curse' }], runs: [{ id: 'R1', module_id: 'M1', name: 'Tuesday', lets_roll_game_id: '42' }] })
  const opened = []
  render(<ModuleList onOpen={(c) => opened.push(c)} />)
  // Existing runs list with their module and lets-roll link.
  assert.match((await screen.findByRole('button', { name: /Tuesday/ })).textContent, /Curse.*Let’s Roll/)
  fireEvent.click(screen.getByRole('button', { name: 'Run Curse' }))
  await waitFor(() => assert.equal(opened.length, 1))
  assert.equal(opened[0].id, 'run:R9')
  assert.equal(opened[0].moduleId, 'M1')
  assert.equal(opened[0].moduleName, 'Curse')
  assert.ok(calls.includes('POST /api/app/runs {"module_id":"M1"}'))
})

test('ModuleList: runs that share a name show when each started', async () => {
  stub({
    modules: [{ id: 'M1', name: 'Curse' }],
    runs: [
      { id: 'R1', module_id: 'M1', name: 'Curse', created_at: '2026-12-01T12:00:00Z' },
      { id: 'R2', module_id: 'M1', name: 'Curse', created_at: '2026-12-15T12:00:00Z' },
    ],
  })
  render(<ModuleList onOpen={() => {}} />)
  await screen.findByText('Your runs')
  const rows = screen.getAllByRole('button', { name: /^Curse.*started/ })
  assert.equal(rows.length, 2)
  assert.notEqual(rows[0].textContent, rows[1].textContent)
})

test('ModuleList: a lets-roll game linked to several runs asks which, first and focused (matg)', async () => {
  stub({
    modules: [{ id: 'M1', name: 'Curse' }],
    runs: [
      { id: 'R1', module_id: 'M1', name: 'Tuesday', lets_roll_game_id: '42', created_at: '2026-01-02T00:00:00Z' },
      { id: 'R2', module_id: 'M1', name: 'Friday', lets_roll_game_id: '42', created_at: '2026-03-04T00:00:00Z' },
      { id: 'R3', module_id: 'M1', name: 'Other', lets_roll_game_id: '7' },
    ],
  })
  const opened = []
  render(<ModuleList gameId="42" onOpen={(c) => opened.push(c)} />)
  const ask = await screen.findByRole('heading', { name: 'Which run?' })
  const headings = screen.getAllByRole('heading').map((h) => h.textContent)
  assert.deepEqual(headings, ['Which run?', 'Your modules', 'Your runs'])
  await waitFor(() => assert.equal(document.activeElement, ask))
  const choices = ask.parentElement.querySelectorAll('ul')[0].querySelectorAll('button')
  assert.deepEqual([...choices].map((b) => b.textContent.split(' ·')[0]), ['Tuesday', 'Friday'])
  fireEvent.click(choices[1])
  assert.equal(opened[0].id, 'run:R2')
})
