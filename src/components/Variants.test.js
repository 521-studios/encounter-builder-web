import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { VariantsEditor, VariantPicker, RunVariantAll, setAllVariants } from './Variants.jsx'

afterEach(() => cleanup())

// gql1.4: rows carry variant tags, rows outside the active variant dim, the
// Config list adds/defaults variants, and the picker sets the pick.
const variants = [{ id: 'lo', name: 'Subtier 1-2', kind: 'subtier', default: true }, { id: 'hi', name: 'Subtier 3-4', kind: 'subtier' }]
const content = [
  { id: 'a', type: 'markdown', markdown: { title: '', body: 'one' }, only_in: ['hi'] },
  { id: 'b', type: 'markdown', markdown: { title: '', body: 'all' } },
]

const mountContent = (props) =>
  render(
    <EncounterContent content={content} entryOf={() => null} released={false} siblings={[]} onOpenEncounter={() => {}}
      onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} variants={variants} active="lo" {...props} />,
  )

test('module: tags toggle only_in; a row outside the active variant is dimmed, not hidden', () => {
  const sets = []
  const { container } = mountContent({ play: false, onSetItem: (id, f) => sets.push([id, f]) })
  const off = container.querySelectorAll('[data-off-variant]')
  assert.equal(off.length, 1)
  assert.equal(off[0].id, 'content-item-a')
  const groups = screen.getAllByRole('group', { name: 'appears in variants' })
  fireEvent.click(groups[1].querySelector('button')) // tag row b with Subtier 1-2
  assert.deepEqual(sets, [['b', { only_in: ['lo'] }]])
  assert.equal(groups[0].querySelectorAll('[aria-pressed="true"]').length, 1)
})

test('VariantsEditor: the first variant added is the default; choosing another moves it', () => {
  const patches = []
  render(<VariantsEditor enc={{ id: 'e', variants: [] }} patch={(p) => patches.push(p)} />)
  fireEvent.click(screen.getByTestId('add-variant'))
  assert.equal(patches[0].variants[0].default, true)
  cleanup()
  patches.length = 0
  render(<VariantsEditor enc={{ id: 'e', variants }} patch={(p) => patches.push(p)} />)
  fireEvent.click(screen.getAllByRole('radio')[1])
  assert.deepEqual(patches[0].variants.map((v) => !!v.default), [false, true])
})

test('VariantPicker: shows the active variant and picks another; hidden without variants', () => {
  const picks = []
  render(<VariantPicker enc={{ variants }} onPick={(v) => picks.push(v)} />)
  const sel = screen.getByRole('combobox', { name: 'variant' })
  assert.equal(sel.value, 'lo')
  fireEvent.change(sel, { target: { value: 'hi' } })
  assert.deepEqual(picks, ['hi'])
  cleanup()
  const { container } = render(<VariantPicker enc={{}} onPick={() => {}} />)
  assert.equal(container.textContent, '')
})

test('run: no tags; other variants hidden until the toggle brings them back dimmed', () => {
  const { container } = mountContent({ play: true, onSetItem: () => {} })
  assert.equal(screen.queryAllByRole('group', { name: 'appears in variants' }).length, 0)
  assert.equal(container.querySelector('#content-item-a'), null)
  fireEvent.click(screen.getByRole('button', { name: 'Show other variants (1)' }))
  assert.ok(container.querySelector('#content-item-a[data-off-variant]'))
})

test('opt-in: no variants shows one add link; bundles only with a subtier; picker label by context', () => {
  const { container } = render(<VariantsEditor enc={{ id: 'e', variants: [] }} patch={() => {}} />)
  assert.equal(container.textContent, '+ Variant (subtier, party size or condition)')
  cleanup()
  render(<VariantsEditor enc={{ id: 'e', variants: [{ id: 'x', name: '5 PCs', kind: 'party', default: true }] }} patch={() => {}} />)
  assert.equal(screen.queryByLabelText('treasure bundles'), null)
  cleanup()
  render(<VariantsEditor enc={{ id: 'e', variants }} patch={() => {}} />)
  assert.ok(screen.getByLabelText('treasure bundles'))
  cleanup()
  render(<VariantPicker enc={{ variants }} play={false} onPick={() => {}} />)
  assert.ok(screen.getByText('Preview as'))
  cleanup()
  render(<VariantPicker enc={{ variants }} play onPick={() => {}} />)
  assert.ok(screen.getByText('Playing'))
})

test('run: an off-variant row says which variants it is for', () => {
  const variants = [{ id: 'a', name: 'Subtier 1-2', kind: 'subtier', default: true }, { id: 'b', name: 'Subtier 3-4', kind: 'subtier' }]
  const content = [{ id: 'x', type: 'xp_award', xp_award: { amount: 10, reason: 'r' }, only_in: ['b'] }]
  render(
    <EncounterContent content={content} variants={variants} active="a" play entryOf={() => null} released={false} siblings={[]} onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} />,
  )
  fireEvent.click(screen.getByTestId('toggle-other-variants'))
  assert.equal(screen.getByTestId('off-variant-cue').textContent, 'Only in Subtier 3-4')
})

// gql1.4.1: a run sets every encounter to a variant by name.
test('run: set every encounter to a variant by name', () => {
  const encs = [
    { id: 'e1', variants }, // default lo → hi
    { id: 'e2', variants: [{ id: 'x', name: 'Subtier 3-4' }], variant: 'x' }, // already on it
    { id: 'e3', variants: [{ id: 'y', name: 'Subtier 3-4' }], status: 'released' }, // released keeps its pick
    { id: 'e4' }, // no variants
  ]
  assert.deepEqual(setAllVariants(encs, 'Subtier 3-4').map(([e, v]) => [e.id, v]), [['e1', 'hi']])
  const picked = []
  render(<RunVariantAll encounters={encs} onSet={(n) => picked.push(n)} />)
  const sel = screen.getByRole('combobox', { name: 'variant for every encounter' })
  assert.deepEqual([...sel.options].map((o) => o.value), ['', 'Subtier 1-2', 'Subtier 3-4'])
  fireEvent.change(sel, { target: { value: 'Subtier 3-4' } })
  assert.deepEqual(picked, ['Subtier 3-4'])
  cleanup()
  const { container } = render(<RunVariantAll encounters={[{ id: 'e4' }]} onSet={() => {}} />)
  assert.equal(container.textContent, '')
})
