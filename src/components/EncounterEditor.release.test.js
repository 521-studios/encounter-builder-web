import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { store, resetStore, registerContext, flushState, encKey } from '../store/store.js'
import { setAnon } from '../api/anon.js'
import { resetPartyTreasure } from '../partyTreasure.js'

// Play state (kills, release, push) lives on a run.
registerContext('c1', { moduleId: 'c1', runId: 'c1' })

// 6m14: Release and its receipt show only when the API reports party-treasure, and a
// failed push offers Retry, which hits /release/retry and shows the new receipt.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  setAnon(false)
  globalThis.fetch = realFetch
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const base = { id: 'e1', name: 'A1', status: 'draft', room_type: 'combat', content: [], exits: [] }

function stub(enc, partyTreasure, calls = [], retryFails = false) {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    calls.push(`${init.method || 'GET'} ${u}`)
    if (u.endsWith('/api/app/me')) return res({ sub: 'gm', party_treasure: partyTreasure, combat_push: true })
    if (u.endsWith('/release/retry')) {
      if (retryFails) return res({ error: 'party-treasure is not configured' }, 503)
      return res({ ...enc, release_push: { at: 'x', ledger_id: 'e1', item_count: 2 } })
    }
    if (u.endsWith('/encounters/e1')) return res(enc)
    if (u.endsWith('/encounters')) return res([enc])
    if (u.endsWith('/chapters')) return res([])
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    return res({})
  }
}

test('EncounterEditor: Release is hidden when party-treasure is not configured', async () => {
  const calls = []
  stub({ ...base, status: 'complete' }, false, calls)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByLabelText('encounter name')
  await waitFor(() => assert.ok(calls.some((c) => c.endsWith('/api/app/me'))))
  assert.equal(screen.queryByRole('button', { name: 'Release to party' }), null)
})

// we5k.2.5: Release lives in the close-out Treasure package, so it shows only
// once the encounter is complete or skipped.
test('EncounterEditor: Release shows in the treasure package once closed out', async () => {
  stub({ ...base, status: 'complete' }, true)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByTestId('treasure-package')
  await screen.findByRole('button', { name: 'Release to party' })
})

test('EncounterEditor: Release is hidden before close-out', async () => {
  const calls = []
  stub(base, true, calls)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByLabelText('encounter name')
  await waitFor(() => assert.ok(calls.some((c) => c.endsWith('/api/app/me'))))
  assert.equal(screen.queryByRole('button', { name: 'Release to party' }), null)
})

test('EncounterEditor: a failed push shows the error and Retry replaces it with the receipt', async () => {
  const calls = []
  const enc = { ...base, status: 'released', release_push: { at: 'x', item_count: 0, error: 'release returned 503' } }
  stub(enc, true, calls)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  const receipt = await screen.findByTestId('release-receipt')
  assert.match(receipt.textContent, /Not sent to the party pool: release returned 503/)
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => assert.match(screen.getByTestId('release-receipt').textContent, /Sent to the party pool: 2 items \(ledger e1\)/))
  assert.ok(calls.includes('POST /api/app/runs/c1/encounters/e1/release/retry'))
  assert.equal(screen.queryByRole('button', { name: 'Retry' }), null)
})

test('EncounterEditor: a failed Retry shows the error and keeps Retry available', async () => {
  const enc = { ...base, status: 'released', release_push: { at: 'x', item_count: 0, error: 'boom' } }
  stub(enc, true, [], true)
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  assert.match((await screen.findByRole('alert')).textContent, /not configured/)
  assert.equal(screen.getByRole('button', { name: 'Retry' }).disabled, false)
  assert.match(screen.getByTestId('release-receipt').textContent, /Not sent to the party pool: boom/)
})

for (const [what, enc, button] of [
  ['release', { ...base, status: 'complete' }, 'Release to party'],
  ['push', { ...base, status: 'prepared', content: [{ id: 'm1', type: 'monster', monster: { ref: { game_id: 'g1' }, count: 1 } }] }, 'Run in lets-roll'],
]) {
  test(`EncounterEditor: when the save before a ${what} fails, the edit is retried and the error stays (byy2)`, async (t) => {
    t.mock.method(window, 'confirm', () => true)
    const calls = []
    stub(enc, true, calls)
    const ok = globalThis.fetch
    let offline = true
    globalThis.fetch = async (url, init = {}) => {
      if (init.method === 'PUT' && offline) throw new Error('offline')
      // The API adds a creature's gear line, which the editor adopts and saves again.
      if (init.method === 'PUT') return res({ ...enc, content: [...enc.content, { id: 't1', type: 'treasure', treasure: { ref: { game_id: 'i1' }, qty: 1 }, from_monster: 'm1' }] })
      return ok(url, init)
    }
    render(<EncounterEditor campaignId="c1" encounterId="e1" context={{ kind: 'run', runId: 'c1', letsRollGameId: 'g1', partyId: 'p1' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: button }))
    await screen.findByText(/offline/)
    assert.equal(flushState(encKey('c1', 'e1')), 'unsaved')
    offline = false
    await act(() => store.encounters.flush('c1', 'e1'))
    await act(() => store.encounters.flush('c1', 'e1'))
    assert.equal(flushState(encKey('c1', 'e1')), 'saved')
    assert.ok(screen.getByText(/offline/)) // nothing was released or pushed
    assert.equal(calls.some((c) => /POST .*(release|push)/.test(c)), false)
  })
}

// k9do: a save still on its way could land after the release's own save and overwrite it.
test('EncounterEditor: neither release button works while a save is on its way (k9do)', async (t) => {
  t.mock.method(window, 'confirm', () => true)
  const calls = []
  const enc = { ...base, status: 'complete' }
  stub(enc, true, calls)
  const ok = globalThis.fetch
  let land
  let gate
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'PUT') await gate
    if (/\/release$/.test(String(url))) return res({ incomplete: [{ item_id: 'x', type: 'treasure', missing: ['name'] }] }, 422)
    return ok(url, init)
  }
  render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Release to party' }))
  const anyway = await screen.findByRole('button', { name: 'Release anyway' })
  await waitFor(() => assert.equal(anyway.disabled, false))
  gate = new Promise((r) => (land = r))
  fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A2' } })
  act(() => void store.encounters.flush('c1', 'e1'))
  assert.equal(anyway.disabled, true)
  assert.equal(screen.getByRole('button', { name: 'Release to party' }).disabled, true)
  land()
  await waitFor(() => assert.equal(anyway.disabled, false))
  fireEvent.click(anyway)
  await waitFor(() => assert.ok(calls.some((c) => c.endsWith('/release?force=true'))))
})

// 6jz2: loot rolled from a table is in the package, and its choices are saved on the roll.
test('EncounterEditor: a rolled item closes out in the package and saves on its roll', async () => {
  const table = { id: 't', type: 'table', table: { name: 'Hoard', die: 'd2', rows: [{ min: 1, max: 2, treasure: { ref: { json: { name: 'Gland', value_cp: 500 } }, qty: 1, value_tiers: { failure: 200 } } }] } }
  const enc = { ...base, status: 'complete', content: [table], rolled: { t: [{ id: 'a', value: 1 }] } }
  stub(enc, true)
  const ok = globalThis.fetch
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    if (init.method !== 'PUT') return ok(url, init)
    puts.push(JSON.parse(init.body))
    return res({ ...enc, ...puts.at(-1), id: 'e1' })
  }
  render(<EncounterEditor campaignId="c1" encounterId="e1" context={{ kind: 'run', runId: 'c1', partyId: 'p1' }} onClose={() => {}} />)
  fireEvent.change(await screen.findByLabelText('Gland check result'), { target: { value: 'failure' } })
  assert.equal(screen.getByTestId('picked-result').textContent, 'Check result: failure, 2 gp') // on the roll, in its table
  await act(() => store.encounters.flush('c1', 'e1'))
  const sent = puts.findLast((p) => p.rolled?.t)
  assert.deepEqual(sent.rolled.t, [{ id: 'a', value: 1, outcomes: { loot: { value_degree: 'failure' } } }])
  assert.deepEqual(sent.content.map((c) => c.id), ['t']) // the rolled line itself is never stored
})

test('EncounterEditor: a released line says how much of it stayed behind, and why (w0hv)', async () => {
  const loot = (name, fields) => ({ ref: { json: { name, value_cp: 500 } }, qty: 3, ...fields })
  const content = [
    { id: 'm', type: 'monster', monster: { ref: { json: { name: 'Orc' } }, count: 2 } },
    { id: 'part', type: 'treasure', treasure: loot('Gem', { qty_moving: 2, state: 'destroyed', state_note: 'one burst' }) },
    { id: 'whole', type: 'treasure', treasure: loot('Ring') },
    { id: 'dead', type: 'treasure', treasure: loot('Axe', { qty: 1, from_creature: 'm:1' }) },
    { id: 'alive', type: 'treasure', treasure: loot('Axe', { qty: 1, from_creature: 'm:2' }) },
    { id: 't', type: 'table', table: { name: 'Hoard', die: 'd2', rows: [{ min: 1, max: 2, treasure: loot('Gland') }] } },
    { id: 'p', type: 'pool', pool: { name: 'Cache', gate: { skill: 'Perception', dc: 20 }, not_found: true } },
    { id: 'hidden', type: 'treasure', treasure: loot('Idol') },
    { id: 'p2', type: 'pool', pool: { name: 'Nook', not_found: true } }, // its check was removed later
    { id: 'nook', type: 'treasure', treasure: loot('Coin case', { qty: 1 }) },
    { id: 'unearned', type: 'treasure', if_resolved: ['r'], treasure: loot('Medal') }, // says Pending instead
    { id: 'r', type: 'resolution', resolution: { name: 'Parley' } },
  ]
  const enc = { ...base, content, kills: { 'm:1': { killed: true } }, rolled: { t: [{ id: 'a', value: 1, outcomes: { loot: { qty_moving: 1, state: 'consumed', state_note: 'drunk' } } }, { id: 'b', value: 2 }] } }
  const context = { kind: 'run', runId: 'c1', partyId: 'p1' }
  stub({ ...enc, status: 'released' }, true)
  render(<EncounterEditor campaignId="c1" encounterId="e1" context={context} onClose={() => {}} />)
  await screen.findAllByTestId('released-note')
  assert.deepEqual(screen.getAllByTestId('released-note').map((n) => n.textContent), [
    '2 of 3 released; 1 destroyed: one burst',
    '0 of 1 released; not killed: left behind',
    '1 of 3 released; 2 consumed: drunk',
    '0 of 3 released; pool not found',
    '0 of 1 released; pool not found',
  ])
  cleanup()
  resetStore()
  stub({ ...enc, status: 'complete' }, true) // not released yet: nothing has gone anywhere
  render(<EncounterEditor campaignId="c1" encounterId="e1" context={context} onClose={() => {}} />)
  await screen.findByTestId('treasure-package')
  assert.equal(screen.queryByTestId('released-note'), null)
})
