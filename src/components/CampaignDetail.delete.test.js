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

test('module: deletes the module; while runs remain the 409 says to delete them first', async () => {
  const deletes = stub(409)
  window.confirm = () => true
  let left = false
  mount(mod, { onDeleted: () => (left = true) })
  fireEvent.click(await screen.findByRole('button', { name: 'Delete module Abomination Vaults' }))
  await waitFor(() => assert.match(screen.getByTestId('delete-error').textContent, /still has runs\. Delete them first/))
  assert.deepEqual(deletes, ['/modules/m1'])
  assert.equal(left, false)
})
