import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup } from '@testing-library/react'
import AfflictionLine from './AfflictionLine.jsx'

afterEach(() => cleanup())

// An affliction's full entry is flat under `affliction` (not stat_block) — the type and
// level live there. A disease with a numeric level → "Disease N"; a curse whose level is
// "Varies" → "Curse Varies" via level_text.
const disease = { name: 'Blueblisters', affliction: { affliction_type: 'disease', level: 3 } }
const varies = { name: 'Doom Curse', affliction: { affliction_type: 'curse', level_text: 'Varies' } }
const entryOf = (id) =>
  id === 'Diseases:1' ? disease : id === 'Curses:1' ? varies : null
const noop = () => {}

test('AfflictionLine renders the affliction header (name+count / Disease level)', () => {
  const affliction = { ref: { game_id: 'Diseases:1' }, count: 2 }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Blueblisters\u00a0\(2\)/)
  assert.equal(screen.getByTestId('affliction-header-level').textContent, 'Disease 3')
})

test('AfflictionLine uses level_text (e.g. Varies) when there is no numeric level', () => {
  const affliction = { ref: { game_id: 'Curses:1' }, count: 1 }
  render(<AfflictionLine affliction={affliction} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.getByTestId('affliction-header-level').textContent, 'Curse Varies')
})

test('AfflictionLine omits "(1)" for a single affliction', () => {
  const affliction = { ref: { game_id: 'Diseases:1' }, count: 1 }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.doesNotMatch(container.textContent, /\(1\)/)
})

test('AfflictionLine shows the search picker (no header) when no affliction is chosen', () => {
  const affliction = { ref: { game_id: '' }, count: 1 }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.queryByTestId('affliction-header'), null)
  assert.ok(container.querySelector('.affliction-search'))
})

// gql1.2.1: a poison is an equipment entry with its affliction under stat_block.
test('AfflictionLine reads a poison (equipment) as "Poison N"', () => {
  const poison = { name: 'Spear Frog Poison', type: 'equipment', stat_block: { level: 1, affliction: { name: 'Spear Frog Poison', saving_throw: { dc: 15, save_type: 'Fort' }, stages: [] } } }
  const affliction = { ref: { game_id: 'p1' }, count: 1 }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={(id) => (id === 'p1' ? poison : null)} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Spear Frog Poison/)
  assert.equal(screen.getByTestId('affliction-header-level').textContent, 'Poison 1')
})

test('7bru: an affliction line cites its source and page, like a creature line', () => {
  const sourced = { ...disease, sources: [{ name: 'Player Core 2', page: 292, type: 'source' }] }
  const affliction = { ref: { game_id: 'x' }, count: 1, nickname: '' }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={() => sourced} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-header-source').textContent, 'Player Core 2\u00a0292')
})

test('gql1.7: a custom affliction (a block in ref.json, no game_id) reads like a catalog one', async () => {
  const affliction = { ref: { json: { name: 'Bog Rot', affliction: { affliction_type: 'disease', level: 2, name: 'Bog Rot' } } }, count: 1 }
  const { container } = render(<AfflictionLine affliction={affliction} entryOf={() => null} onChange={() => {}} onRemove={() => {}} />)
  assert.equal(container.querySelector('.affliction-search'), null)
  assert.match(container.textContent, /Bog Rot/)
  assert.equal(screen.getByTestId('affliction-header-level').textContent, 'Disease 2')
  const { default: AfflictionView } = await import('./AfflictionView.jsx')
  cleanup()
  const v = render(<AfflictionView gameId="" json={affliction.ref.json} />)
  assert.doesNotMatch(v.container.textContent, /Loading/)
})

test('gql1.7: a custom poison block (stat_block.affliction, as the catalog lifts it) renders unwrapped, unnamed falls back', async () => {
  const { default: AfflictionView } = await import('./AfflictionView.jsx')
  const json = { name: 'Lich Dust', stat_block: { level: 9, affliction: { saving_throw: 'DC 28 Fortitude', onset: '10 minutes' } } }
  const { container } = render(<AfflictionView gameId="" json={json} />)
  assert.match(container.textContent, /10 minutes/)
  cleanup()
  const r = render(<AfflictionLine affliction={{ ref: { json: { affliction: { level: 1 } } }, count: 1 }} entryOf={() => null} onChange={() => {}} onRemove={() => {}} />)
  assert.match(r.container.textContent, /custom affliction/)
})

test('gql1.7: AfflictionView renders a custom block without fetching', async () => {
  const { default: AfflictionView } = await import('./AfflictionView.jsx')
  const { pfsrd2 } = await import('../api/pfsrd2.js')
  const real = pfsrd2.entryFull
  const fetched = []
  pfsrd2.entryFull = async (id) => { fetched.push(id); throw new Error('boom') }
  try {
    const json = { name: 'Bog Rot', affliction: { name: 'Bog Rot', affliction_type: 'disease', level: 2, stages: [{ name: 'Stage 1', effect: 'sickened 1', duration: '1 day' }] } }
    const { container } = render(<AfflictionView gameId="" json={json} />)
    await new Promise((r) => setTimeout(r, 0))
    assert.match(container.textContent, /sickened 1/)
    assert.doesNotMatch(container.textContent, /Could not load/)
    assert.deepEqual(fetched, [])
  } finally {
    pfsrd2.entryFull = real
  }
})
