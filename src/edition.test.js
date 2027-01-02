import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { render, screen, cleanup, fireEvent, waitFor, renderHook } from '@testing-library/react'
import { EditionContext, preferEdition, useEditionSearch } from './edition.js'
import CampaignDetail from './components/CampaignDetail.jsx'
import TreasureLine from './components/TreasureLine.jsx'
import { settings as settingsApi } from './api/settings.js'
import { resetStore, registerContext } from './store/store.js'

// fe1z: a legacy module shows and picks the legacy side of a legacy/remastered pair.
const legacy = { game_id: 'b1', name: 'Mitflit', edition: 'legacy' }
const remastered = { game_id: 'mc1', name: 'Mitflit', edition: 'remastered', alternate: legacy }
const only = { game_id: 'x', name: 'Only Remastered', edition: 'remastered' }

test('preferEdition: the wanted side comes forward with the other behind the ↔; no setting changes nothing', () => {
  assert.deepEqual(preferEdition([remastered, only, legacy], 'legacy'), [
    { ...legacy, alternate: { game_id: 'mc1', name: 'Mitflit', edition: 'remastered' } },
    only, // no legacy side: kept
    legacy, // already legacy: kept
  ])
  assert.deepEqual(preferEdition([remastered], 'remastered'), [remastered])
  const rs = [remastered]
  assert.equal(preferEdition(rs, null), rs)
  assert.equal(preferEdition(null, 'legacy'), null)
})

test('useEditionSearch: wraps the search only inside a module with an edition', async () => {
  const search = async () => [remastered]
  const plain = renderHook(() => useEditionSearch(search))
  assert.equal(plain.result.current, search)
  const wrapper = ({ children }) => createElement(EditionContext.Provider, { value: 'legacy' }, children)
  const { result } = renderHook(() => useEditionSearch(search), { wrapper })
  assert.equal((await result.current('mit'))[0].game_id, 'b1')
})

registerContext('m1', { moduleId: 'm1' })
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})
const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })

test('the module page sets the edition; a party edit after it keeps it (PUT replaces the settings)', async () => {
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'PUT') return puts.push(JSON.parse(init.body)), res(JSON.parse(init.body))
    if (u.endsWith('/settings')) return res({ party_level: 3 })
    return res([])
  }
  render(<CampaignDetail campaign={{ id: 'm1', kind: 'module', name: 'AV' }} onCampaignChange={() => {}} onClose={() => {}} />)
  const sel = await screen.findByRole('combobox', { name: 'edition' })
  assert.equal(sel.value, '')
  fireEvent.change(sel, { target: { value: 'legacy' } })
  settingsApi.flush('m1')
  await waitFor(() => assert.deepEqual(puts.at(-1), { party_level: 3, edition: 'legacy', content: [] }))
  fireEvent.change(screen.getByLabelText('party size'), { target: { value: '5' } })
  settingsApi.flush('m1')
  await waitFor(() => assert.deepEqual(puts.at(-1), { party_level: 3, party_size: 5, edition: 'legacy', content: [] }))
  fireEvent.change(sel, { target: { value: '' } })
  settingsApi.flush('m1')
  await waitFor(() => assert.deepEqual(puts.at(-1), { party_level: 3, party_size: 5, content: [] }))
})

test('wf91: a legacy module’s treasure search picks the legacy item', async () => {
  const potion = { game_id: 'i-rem', name: 'Healing Potion (Minor)', type: 'equipment', edition: 'remastered', alternate: { game_id: 'i-leg', name: 'Healing Potion (Minor)', type: 'equipment', edition: 'legacy' } }
  globalThis.fetch = async (url) => res(String(url).includes('/search/suggest/unified') ? [potion] : [])
  let picked
  render(
    createElement(EditionContext.Provider, { value: 'legacy' }, createElement(TreasureLine, { treasure: { ref: { game_id: '' }, qty: 1 }, creatures: [], onChange: (t) => (picked = t), onRemove: () => {} })),
  )
  fireEvent.change(screen.getByTestId('item-search'), { target: { value: 'healing' } })
  const rows = await screen.findAllByTestId('item-search-result', {}, { timeout: 2000 })
  fireEvent.click(rows[0])
  await waitFor(() => assert.ok(picked))
  assert.equal(picked.ref.game_id, 'i-leg')
})
