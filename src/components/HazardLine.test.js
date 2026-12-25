import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import HazardLine from './HazardLine.jsx'

afterEach(() => cleanup())

// A hazard's full entry is flat under `hazard` (not stat_block) — level lives there.
const entry = { name: 'Web Lurker Noose', hazard: { level: 2, complexity: 'Complex' } }
const entryOf = (id) => (id === 'Hazards:1' ? entry : null)
const noop = () => {}

test('HazardLine renders the hazard header (name+count / HAZARD level)', () => {
  const hazard = { ref: { game_id: 'Hazards:1' }, count: 2, nickname: '' }
  const { container } = render(<HazardLine hazard={hazard} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Web Lurker Noose\u00a0\(2\)/)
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

test('f3vv: edit offers No XP; ticking it sets no_xp, unticking drops it; the header says "no XP"', () => {
  const changes = []
  const hazard = { ref: { game_id: 'Hazards:1' }, count: 1, nickname: '' }
  const { rerender, container } = render(<HazardLine hazard={hazard} entryOf={entryOf} onChange={(h) => changes.push(h)} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-noxp-tag'), null)
  fireEvent.click(screen.getByRole('button', { name: 'edit' }))
  fireEvent.click(screen.getByRole('checkbox', { name: 'No XP' }))
  assert.equal(changes.at(-1).no_xp, true)
  rerender(<HazardLine hazard={{ ...hazard, no_xp: true }} entryOf={entryOf} onChange={(h) => changes.push(h)} onRemove={noop} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'No XP' }))
  assert.equal(changes.at(-1).no_xp, undefined)
  fireEvent.click(screen.getByRole('button', { name: 'done' }))
  rerender(<HazardLine hazard={{ ...hazard, no_xp: true }} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-noxp-tag').textContent, 'no XP')
})

// 5tr6/tzmy: "Spike launchers (4)": the count is on the card, not behind edit, and it
// isn't offered on a released (read-only) encounter.
test('HazardLine: the count is on the card without edit', () => {
  const changes = []
  render(<HazardLine hazard={{ ref: { game_id: 'Hazards:1' }, count: 1, nickname: '' }} entryOf={entryOf} onChange={(h) => changes.push(h)} onRemove={noop} />)
  fireEvent.change(screen.getByLabelText('count'), { target: { value: '4' } })
  assert.equal(changes.at(-1).count, 4)
  cleanup()
  render(<HazardLine hazard={{ ref: { game_id: 'Hazards:1' }, count: 4, nickname: '' }} entryOf={entryOf} disabled onChange={noop} onRemove={noop} />)
  assert.equal(screen.queryByLabelText('count'), null)
})

test('HazardLine: clearing the count keeps the last one until a number is typed', () => {
  const changes = []
  render(<HazardLine hazard={{ ref: { game_id: 'Hazards:1' }, count: 4, nickname: '' }} entryOf={entryOf} onChange={(h) => changes.push(h)} onRemove={noop} />)
  const box = screen.getByLabelText('count')
  fireEvent.change(box, { target: { value: '' } })
  assert.equal(changes.length, 0)
  assert.equal(box.value, '')
  fireEvent.change(box, { target: { value: '2' } })
  assert.equal(changes.at(-1).count, 2)
  fireEvent.change(box, { target: { value: '0' } })
  assert.equal(changes.length, 1)
})

test('3qik: a hazard with no complexity asks for one; a saved pick can be cleared', () => {
  const edits = []
  const bare = { name: 'Collapsing Ice', hazard: { level: 1 } }
  const line = (hazard, e, props) => <HazardLine hazard={{ ref: { game_id: 'h' }, count: 1, ...hazard }} entryOf={() => e} onChange={(h) => edits.push(h)} onRemove={noop} {...props} />
  const { rerender } = render(line({}, bare))
  const select = () => screen.queryByLabelText('hazard complexity')
  assert.equal(select().value, '')
  fireEvent.change(select(), { target: { value: 'simple' } })
  assert.equal(edits.at(-1).complexity, 'simple')

  rerender(line({ complexity: 'simple' }, entry)) // the data has since gained Complex
  fireEvent.change(select(), { target: { value: '' } })
  assert.equal(edits.at(-1).complexity, undefined)

  rerender(line({}, entry))
  assert.equal(select(), null) // the data says: nothing to ask
  rerender(line({}, null))
  assert.equal(select(), null) // still loading
  rerender(line({ ref: { json: { name: 'Mine', hazard: { level: 1 } } } }, null))
  assert.equal(select(), null) // a custom block has its own field
})
