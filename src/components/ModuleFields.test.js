import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import CampaignDetail from './CampaignDetail.jsx'
import { resetStore, registerContext, modKey } from '../store/store.js'

// b5vd: a module's name and book autosave on its settings page, through the store.
registerContext('module:m1', { moduleId: 'm1' })
const realFetch = globalThis.fetch
const realConfirm = window.confirm
const realError = console.error
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
  window.confirm = realConfirm
  console.error = realError
})
const mod = { id: 'module:m1', kind: 'module', moduleId: 'm1', name: 'Untitled module', source: { name: 'Old Book', page: 4 } }
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })
function stub({ putStatus = 200 } = {}) {
  const writes = []
  const server = { putStatus }
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace(/^.*\/api\/app/, '')
    if (init.method === 'PUT' || init.method === 'DELETE') {
      const body = init.body ? JSON.parse(init.body) : null
      writes.push([init.method, path, body])
      return init.method === 'PUT' && server.putStatus >= 400 ? res({ error: 'nope' }, server.putStatus) : res({ id: 'm1', ...body })
    }
    return res(path.endsWith('/settings') ? { party_level: 1, party_size: 4 } : [])
  }
  return { writes, server }
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const mount = async (props = {}) => {
  const view = render(<CampaignDetail campaign={mod} onCampaignChange={() => {}} onClose={() => {}} {...props} />)
  await screen.findByLabelText('module name')
  return view
}

test('module fields: only a fresh module opens with its name selected', async () => {
  stub()
  await mount()
  assert.notEqual(document.activeElement, screen.getByLabelText('module name'))
  cleanup()
  await mount({ fresh: true })
  const name = screen.getByLabelText('module name')
  assert.equal(document.activeElement, name)
  assert.equal(name.selectionEnd - name.selectionStart, 'Untitled module'.length)
})

test('module fields: typing autosaves name and book together, with no blur', async () => {
  const { writes } = stub()
  const changes = []
  await mount({ onCampaignChange: (c) => changes.push(c) })
  type('module name', ' Sunless Vault ')
  type('book', ' New Book ')
  assert.equal(screen.getByTestId('settings-saved').textContent, 'Unsaved…')
  await waitFor(() => assert.equal(changes.length, 1), { timeout: 3000 })
  assert.deepEqual(writes, [['PUT', '/modules/m1', { name: 'Sunless Vault', source: { name: 'New Book', page: 4 } }]])
  assert.equal(changes[0].name, 'Sunless Vault')
  assert.equal(screen.getByTestId('settings-saved').textContent, 'Saved')
})

test('module fields: leaving saves at once; a blank name keeps the saved one, a blank book clears it', async () => {
  const { writes } = stub()
  const { unmount } = await mount()
  type('module name', '  ')
  assert.match(screen.getByRole('alert').textContent, /Name is required/)
  type('book', '')
  unmount()
  await waitFor(() => assert.equal(writes.length, 1), { timeout: 500 })
  assert.deepEqual(writes[0][2], { name: 'Untitled module', source: null })
})

test('module fields: a failed save shows in the header and reaches the app banner, even after leaving', async () => {
  console.error = () => {}
  const { server } = stub({ putStatus: 500 })
  const failed = []
  const saved = []
  const { unmount } = await mount({ onSaveError: (...a) => failed.push(a), onSaved: (s) => saved.push(s) })
  type('module name', 'Vault')
  await waitFor(() => assert.equal(screen.getByTestId('settings-saved').textContent, 'Save failed'), { timeout: 3000 })
  assert.deepEqual(failed, [['module “Vault”', modKey('module:m1')]])
  type('module name', 'Vault 2')
  unmount()
  await waitFor(() => assert.equal(failed.length, 2), { timeout: 500 })
  server.putStatus = 200
  await mount({ onSaved: (s) => saved.push(s) })
  type('module name', 'Vault 3')
  await waitFor(() => assert.deepEqual(saved, [{ id: modKey('module:m1') }]), { timeout: 3000 }) // clears that banner
})

test('module fields: Delete module saves a pending rename first, so none lands after it', async () => {
  const { writes } = stub()
  window.confirm = () => true
  let gone = false
  const { unmount } = await mount({ onDeleted: () => (gone = true) })
  type('module name', 'Vault')
  fireEvent.click(screen.getByRole('button', { name: /^Delete module/ }))
  await waitFor(() => assert.ok(gone))
  unmount()
  await new Promise((r) => setTimeout(r, 900))
  assert.deepEqual(writes.map((w) => w[0]), ['PUT', 'DELETE'])
})
