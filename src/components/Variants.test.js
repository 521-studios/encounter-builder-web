import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { VariantsEditor, VariantPicker } from './Variants.jsx'

afterEach(() => cleanup())

// gql1.4: rows carry variant tags, rows outside the active variant dim, the
// Config list adds/defaults variants, and the picker sets the pick.
const variants = [{ id: 'lo', name: 'Subtier 1-2', kind: 'subtier', default: true }, { id: 'hi', name: 'Subtier 3-4', kind: 'subtier' }]
const content = [
  { id: 'a', type: 'markdown', markdown: { title: '', body: 'one' }, only_in: ['hi'] },
  { id: 'b', type: 'markdown', markdown: { title: '', body: 'all' } },
]

test('content rows: tags toggle only_in; a row outside the active variant is dimmed', () => {
  const sets = []
  const { container } = render(
    <EncounterContent content={content} entryOf={() => null} released={false} siblings={[]} onOpenEncounter={() => {}}
      onSetItem={(id, f) => sets.push([id, f])} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} variants={variants} active="lo" />,
  )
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
