import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup } from '@testing-library/react'
import HazardLine from './HazardLine.jsx'

afterEach(() => cleanup())

// A hazard's full entry is flat under `hazard` (not stat_block) — level lives there.
const entry = { name: 'Web Lurker Noose', hazard: { level: 2, complexity: 'Complex' } }
const entryOf = (id) => (id === 'Hazards:1' ? entry : null)
const noop = () => {}

test('HazardLine renders the hazard header (name+count / HAZARD level)', () => {
  const hazard = { ref: { game_id: 'Hazards:1' }, count: 2, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Web Lurker Noose \(2\)/)
  assert.equal(screen.getByTestId('hazard-header-level').textContent, 'HAZARD 2')
})

test('HazardLine omits "(1)" for a single hazard', () => {
  const hazard = { ref: { game_id: 'Hazards:1' }, count: 1, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.doesNotMatch(container.textContent, /\(1\)/)
})

test('HazardLine shows the search picker (no header) when no hazard is chosen', () => {
  const hazard = { ref: { game_id: '' }, count: 1, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.queryByTestId('hazard-header'), null)
  assert.ok(container.querySelector('.hazard-search'))
})

test('7bru: a hazard line cites its source and page, like a creature line', () => {
  const sourced = { ...entry, sources: [{ name: 'GM Core', page: 104, type: 'source' }] }
  const hazard = { ref: { game_id: 'Hazards:1' }, count: 1, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={() => sourced} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-header-source').textContent, 'GM Core\u00a0104')
})

test('gql1.7: a custom hazard (a block in ref.json, no game_id) reads like a catalog one', () => {
  const hazard = { ref: { json: { name: 'Rigged Floor', hazard: { level: 3, complexity: 'Simple', ac: 18, description: 'Loose boards.' } } }, count: 1, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={() => null} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.hazard-search'), null)
  assert.match(container.textContent, /Rigged Floor/)
  assert.equal(screen.getByTestId('hazard-header-level').textContent, 'HAZARD 3')
})

test('gql1.7: HazardView renders a custom block without fetching', async () => {
  const { default: HazardView } = await import('./HazardView.jsx')
  const { pfsrd2 } = await import('../api/pfsrd2.js')
  const real = pfsrd2.entryFull
  const fetched = []
  pfsrd2.entryFull = async (id) => { fetched.push(id); throw new Error('boom') }
  try {
    const { container } = render(<HazardView gameId="" json={{ name: 'Rigged Floor', hazard: { name: 'Rigged Floor', level: 3, description: 'Loose boards.' } }} />)
    await new Promise((r) => setTimeout(r, 0))
    assert.match(container.textContent, /Loose boards\./)
    assert.doesNotMatch(container.textContent, /Could not load/)
    assert.deepEqual(fetched, [])
  } finally {
    pfsrd2.entryFull = real
  }
})

test('gql1.7: a custom hazard with no name is titled "custom hazard"', () => {
  const hazard = { ref: { json: { hazard: { level: 1 } } }, count: 1, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={() => null} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /custom hazard/)
})
