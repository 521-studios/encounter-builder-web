import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import CampaignDetail from './CampaignDetail.jsx'
import { resetStore, registerContext } from '../store/store.js'

// b9wd: Delete run / Delete module at the foot of the settings page, behind a confirm.
registerContext('run:r1', { moduleId: 'm1', runId: 'r1' })
registerContext('module:m1', { moduleId: 'm1' })
const realFetch = globalThis.fetch
const realConfirm = window.confirm
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
  window.confirm = realConfirm
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
function stub(deleteStatus = 204) {
  const deletes = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'DELETE') {
      deletes.push(u.replace(/^.*\/api\/app/, ''))
      return res(deleteStatus === 204 ? null : { error: 'runs still use this module' }, deleteStatus)
    }
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res([])
  }
  return deletes
}
const run = { id: 'run:r1', kind: 'run', name: 'Tuesday group', runId: 'r1', moduleId: 'm1', moduleName: 'Abomination Vaults' }
const mod = { id: 'module:m1', kind: 'module', name: 'Abomination Vaults', moduleId: 'm1' }
const mount = (campaign, props = {}) => render(<CampaignDetail campaign={campaign} onCampaignChange={() => {}} onClose={() => {}} {...props} />)

test('run: confirm says what goes and what stays; yes deletes the run and leaves it', async () => {
  const deletes = stub()
  let asked = ''
  window.confirm = (msg) => ((asked = msg), true)
  let left = false
  mount(run, { onDeleted: () => (left = true) })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete run Tuesday group' }))
  await waitFor(() => assert.ok(left))
  assert.deepEqual(deletes, ['/runs/r1'])
  assert.match(asked, /Tuesday group/)
  assert.match(asked, /stays with the party/)
  assert.match(asked, /"Abomination Vaults" is kept/)
})

test('cancel at the confirm deletes nothing', async () => {
  const deletes = stub()
  window.confirm = () => false
  let left = false
  mount(run, { onDeleted: () => (left = true) })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete run Tuesday group' }))
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(deletes, [])
  assert.equal(left, false)
})

function stubModule({ runs = [], deleteStatus = 204, runsAfter } = {}) {
  const calls = []
  let deleted = false
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url).replace(/^.*\/api\/app/, '')
    calls.push(`${init.method || 'GET'} ${u}`)
    if (init.method === 'DELETE') {
      deleted = true
      return res(deleteStatus === 204 ? null : { error: 'boom' }, deleteStatus)
    }
    if (u === '/runs') return res(deleted && runsAfter ? runsAfter : runs)
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res([])
  }
  return calls
}
const tue = { id: 'r1', module_id: 'm1', name: 'Tuesday group' }
const unnamed = { id: 'r3', module_id: 'm1', name: '' }
const thu = { id: 'r2', module_id: 'm1', name: 'Thursday group' }
const other = { id: 'r9', module_id: 'm9', name: 'Other module' }

test('module with runs: no confirm; names each run, and a name opens that run', async () => {
  const calls = stubModule({ runs: [tue, other, thu, unnamed] })
  window.confirm = () => assert.fail('no confirm while runs block the delete')
  const opened = []
  mount(mod, { onOpenRun: (r) => opened.push(r.id), onDeleted: () => assert.fail('not deleted') })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete module Abomination Vaults' }))
  const line = await screen.findByTestId('delete-blocked')
  assert.equal(line.textContent, 'Runs still use this module: Tuesday group, Thursday group, Untitled run. Delete them first, then the module.')
  fireEvent.click(screen.getByRole('button', { name: 'Thursday group' }))
  assert.deepEqual(opened, ['r2'])
  assert.ok(!calls.some((c) => c.startsWith('DELETE')))
})

test('module with no runs: confirm, delete, leave', async () => {
  const calls = stubModule()
  window.confirm = () => true
  let left = false
  mount(mod, { onDeleted: () => (left = true) })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete module Abomination Vaults' }))
  await waitFor(() => assert.ok(left))
  assert.ok(calls.includes('DELETE /modules/m1'))
})

test('a run started after the check: the 409 names it', async () => {
  stubModule({ deleteStatus: 409, runsAfter: [tue] })
  window.confirm = () => true
  mount(mod, { onDeleted: () => assert.fail('not deleted') })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete module Abomination Vaults' }))
  await waitFor(() => assert.match(screen.getByTestId('delete-blocked').textContent, /Tuesday group/))
})

test('a failed delete (500) shows the error and stays on the page', async () => {
  stub(500)
  window.confirm = () => true
  mount(run, { onDeleted: () => assert.fail('must stay') })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete run Tuesday group' }))
  await waitFor(() => assert.ok(screen.getByTestId('delete-error').textContent))
  assert.ok(screen.getByTestId('campaign-detail'))
})

test('a network failure shows the error and stays on the page', async () => {
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'DELETE') throw new TypeError('Failed to fetch')
    return String(url).endsWith('/settings') ? res({ party_level: 1, party_size: 4 }) : res([])
  }
  window.confirm = () => true
  mount(run, { onDeleted: () => assert.fail('must stay') })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete run Tuesday group' }))
  await waitFor(() => assert.ok(screen.getByTestId('delete-error').textContent))
})

test('3qik: the campaign Summary names the hazards each chapter XP leaves out', async () => {
  const content = [
    { id: 'm', type: 'monster', monster: { ref: { json: { stat_block: { creature_type: { level: 1 } } } }, count: 1 } },
    { id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Ice', hazard: { level: 0 } } }, count: 2 } },
  ]
  stub()
  const empty = globalThis.fetch
  globalThis.fetch = async (url, init) => (String(url).endsWith('/encounters') ? res([{ id: 'e1', name: 'Den', content }]) : empty(url, init))
  mount(run)
  assert.ok(await screen.findByRole('cell', { name: '40 XP + 2 hazards of unknown complexity' }))
})
