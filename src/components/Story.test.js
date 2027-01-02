import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import CampaignDetail from './CampaignDetail.jsx'
import ChapterDetail from './ChapterDetail.jsx'
import { resetStore, saveAll } from '../store/store.js'

// qkv8e: a module's and a chapter's own text and pictures. Saving them with someone else is in mergedSaves.test.js.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })

test('the module’s page: a refused save says why there, once, and only tells the app once the page is closed', async (t) => {
  t.mock.method(console, 'error', () => {})
  const told = []
  let [status, error] = [200, '']
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'PUT') return status === 200 ? res({ ...JSON.parse(init.body), rev: 'r' }) : res({ error }, status)
    return res(String(url).endsWith('/settings') ? { party_level: 3 } : [])
  }
  render(<CampaignDetail campaign={{ id: 'm1', kind: 'module', moduleId: 'm1', name: 'Mill', access: 'owner' }} onCampaignChange={() => {}} onClose={() => {}} onSaveError={(what, id, e) => told.push([what, id, e.status])} />)
  await screen.findByLabelText('edition')
  const save = async (level, answer, why = '') => {
    ;[status, error] = [answer, why]
    fireEvent.change(screen.getByLabelText('party level'), { target: { value: level } })
    await act(() => saveAll())
    return screen.queryAllByRole('alert').map((a) => a.textContent)
  }
  const picture = 'couldn’t read the picture you added; choose it again, saved as PNG, or remove it'
  assert.deepEqual(await save('4', 400, picture), [`That wasn’t saved: ${picture}.`])
  const big = 'this text is too big to save; shorten it, or move some of it to a chapter or an encounter'
  assert.deepEqual(await save('5', 413, big), [`That wasn’t saved: ${big}.`])
  assert.deepEqual(told, [])
  assert.deepEqual(await save('6', 500, 'could not save settings'), ['That wasn’t saved: could not save settings.'])
  assert.deepEqual(told.splice(0), [['campaign settings', 'm1', 500]], 'one that failed some other way still raises the banner')
  assert.deepEqual(await save('7', 403, 'not_open'), [], 'the app’s own notice says that one')
  await save('8', 400, picture)
  assert.deepEqual(await save('9', 200), [], 'gone with the next save')
  told.length = 0
  ;[status, error] = [400, picture]
  fireEvent.change(screen.getByLabelText('party level'), { target: { value: '10' } })
  cleanup()
  await waitFor(() => assert.deepEqual(told, [['campaign settings', 'm1', 400]]))
})
