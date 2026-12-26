import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { useState } from 'react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { reorderById } from '../model.js'
import EncounterContent from './EncounterContent.jsx'

afterEach(() => cleanup())

const content = ['a', 'b', 'c'].map((id) => ({ id, type: 'markdown', markdown: `text ${id}` }))

function mount(props = {}) {
  const moves = []
  render(
    <EncounterContent
      content={content}
      entryOf={() => null}
      released={false}
      siblings={[]}
      onOpenEncounter={() => {}}
      onSetItem={() => {}}
      onAdd={() => {}}
      onRemove={() => {}}
      onReorder={(from, to) => moves.push([from, to])}
      {...props}
    />,
  )
  return moves
}

// mfit: the drag handle is a keyboard reorder control too.
test('EncounterContent: arrow keys on a focused handle move the row up/down', () => {
  const moves = mount()
  const handles = screen.getAllByRole('button', { name: /reorder/ })
  assert.equal(handles.length, 3)
  assert.equal(handles[1].tabIndex, 0)
  fireEvent.keyDown(handles[1], { key: 'ArrowUp' })
  fireEvent.keyDown(handles[1], { key: 'ArrowDown' })
  assert.deepEqual(moves, [['b', 'a'], ['b', 'c']])
})

test('EncounterContent: arrows at the ends and other keys do nothing', () => {
  const moves = mount()
  const handles = screen.getAllByRole('button', { name: /reorder/ })
  fireEvent.keyDown(handles[0], { key: 'ArrowUp' })
  fireEvent.keyDown(handles[2], { key: 'ArrowDown' })
  fireEvent.keyDown(handles[1], { key: 'Enter' })
  fireEvent.keyDown(handles[1], { key: 'ArrowUp', altKey: true })
  fireEvent.keyDown(handles[1], { key: 'ArrowDown', ctrlKey: true })
  assert.deepEqual(moves, [])
})

// A handled arrow must not also scroll the page, and an ignored one must.
test('EncounterContent: a handled arrow prevents the default scroll', () => {
  mount()
  const handles = screen.getAllByRole('button', { name: /reorder/ })
  assert.equal(fireEvent.keyDown(handles[1], { key: 'ArrowUp' }), false) // false = default prevented
  assert.equal(fireEvent.keyDown(handles[0], { key: 'ArrowUp' }), true) // at the top: not handled
})

// Moving a row re-orders the DOM, which drops focus; it must land back on the moved row.
test('EncounterContent: focus follows the moved row', async () => {
  function Harness() {
    const [list, setList] = useState(content)
    return (
      <EncounterContent
        content={list}
        entryOf={() => null}
        released={false}
        siblings={[]}
        onOpenEncounter={() => {}}
        onSetItem={() => {}}
        onAdd={() => {}}
        onRemove={() => {}}
        onReorder={(from, to) => {
          // Browsers drop focus when a focused node is moved (insertBefore). jsdom
          // doesn't, so drop it here the way a browser would.
          document.activeElement?.blur()
          setList((l) => reorderById(l, from, to))
        }}
      />
    )
  }
  render(<Harness />)
  const b = document.querySelector('#content-item-b .drag-handle')
  b.focus()
  fireEvent.keyDown(b, { key: 'ArrowDown' })
  await new Promise((r) => requestAnimationFrame(r))
  assert.deepEqual([...document.querySelectorAll('.challenge-row')].map((r) => r.id), ['content-item-a', 'content-item-c', 'content-item-b'])
  assert.equal(document.activeElement, document.querySelector('#content-item-b .drag-handle'))
})

test('EncounterContent: a released encounter has no reorder handles', () => {
  mount({ released: true })
  assert.equal(screen.queryAllByRole('button', { name: /reorder/ }).length, 0)
})

// gql1.8: a creature's gear line whose item the printed treasure already lists offers,
// never forces, folding into that line.
test('EncounterContent: a gear line twinned with printed treasure offers to use that line', () => {
  const sets = []
  const removed = []
  const ref = { game_id: 'Weapons:1' }
  mount({
    content: [
      { id: 'pt', type: 'treasure', treasure: { _key: 'a', ref, qty: 1 } },
      { id: 'g1', type: 'treasure', treasure: { _key: 'b', ref: { entry_id: 'w1', ...ref }, qty: 1, from_creature: 'm:1' } }, // a newer copy
    ],
    onSetItem: (id, f) => sets.push([id, f.treasure?.from_creature]),
    onRemove: (id) => removed.push(id),
  })
  assert.equal(screen.getAllByTestId('gear-twin').length, 1)
  fireEvent.click(screen.getByRole('button', { name: /Use that line/ }))
  assert.deepEqual(sets, [['pt', 'm:1']])
  assert.deepEqual(removed, ['g1'])
})

test('EncounterContent: a line is named by its entry id', () => {
  const treasure = { _key: 'a', ref: { entry_id: 'w1', game_id: 'shared' }, qty: 1 }
  mount({ content: [{ id: 't', type: 'treasure', treasure }], entryOf: (id) => (id === 'w1' ? { name: 'Longsword' } : null) })
  assert.ok(screen.getAllByLabelText(/Treasure: Longsword/).length)
})

// mysy: after + Add → Box text, typing goes into the new text, not back to + Add.
test('EncounterContent: a new row takes focus in its first field', async () => {
  // jsdom has no <dialog> methods; a browser's close() hands focus back to + Add.
  const D = window.HTMLDialogElement?.prototype ?? window.HTMLUnknownElement.prototype
  D.close ??= function () { document.querySelector('[data-testid="add-content"]').focus() }
  function Harness() {
    const [list, setList] = useState([])
    return (
      <EncounterContent
        content={list}
        entryOf={() => null}
        released={false}
        siblings={[]}
        onOpenEncounter={() => {}}
        onSetItem={() => {}}
        onAdd={(item) => setList((l) => [...l, item])}
        onRemove={() => {}}
        onReorder={() => {}}
      />
    )
  }
  render(<Harness />)
  for (const [label, field] of [['Box text', 'box text body'], ['Coin', 'gp'], ['Monster', 'search a monster…']]) {
    fireEvent.click(screen.getByRole('button', { name: label, hidden: true }))
    await new Promise((r) => requestAnimationFrame(r))
    const rows = document.querySelectorAll('.challenge-row')
    const last = rows[rows.length - 1]
    assert.equal(document.activeElement.getAttribute('aria-label') || document.activeElement.placeholder, field, label)
    assert.ok(last.contains(document.activeElement), `${label}: focus is in the new row`)
  }
})
