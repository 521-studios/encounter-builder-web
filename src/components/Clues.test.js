import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { ClueRollup, clueTrigger } from './Clues.jsx'
import { toEncounterInput } from '../model.js'

afterEach(() => cleanup())

// gql1.10: clue rows author in a module, tick as found in a run, roll up per run.
const siblings = [{ id: 'e24', name: 'E24. Study' }, { id: 'e2', name: 'E2. Luggage' }]
const clue = { id: 'k1', type: 'clue', clue: { name: "Ralso's journal", text: 'Names Pratchett', check: { skill: 'Perception', dc: 18 }, after: ['e24', 'self'] } }
const mount = (props) =>
  render(
    <EncounterContent content={[clue]} entryOf={() => null} released={false} siblings={siblings} selfId="self" onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} {...props} />,
  )

test('trigger: skill + DC and what it needs first, ignoring its own scene', () => {
  assert.equal(clueTrigger(clue.clue, siblings, 'self'), 'Perception DC 18 · needs E24. Study first')
  assert.equal(clueTrigger({ name: 'x' }, siblings, 'self'), '')
})

test('run: a clue card shows its trigger and ticks found', () => {
  const ticks = []
  mount({ play: true, found: [], onFound: (f) => ticks.push(f) })
  assert.equal(screen.getByTestId('clue-trigger').textContent, 'Perception DC 18 · needs E24. Study first')
  fireEvent.click(screen.getByRole('checkbox', { name: /Ralso's journal/ }))
  assert.deepEqual(ticks, [['k1']])
})

test('module: needs-first chips add and remove encounters, never the clue’s own scene', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  const group = screen.getByRole('group', { name: 'clue needs first' })
  assert.equal(group.querySelectorAll('button').length, 1) // e24 only; 'self' is ignored
  fireEvent.change(screen.getByLabelText('add an encounter this clue needs first'), { target: { value: 'e2' } })
  assert.deepEqual(sets.at(-1).clue.after, ['e24', 'e2'])
})

test('rollup: hidden without clues; counts found per run', () => {
  const { container } = render(<ClueRollup encounters={[{ id: 'a', content: [] }]} />)
  assert.equal(container.textContent, '')
  cleanup()
  render(<ClueRollup encounters={[{ id: 'a', name: 'E24', found: ['k1'], content: [clue, { ...clue, id: 'k2', clue: { name: 'Ledger' } }] }]} />)
  assert.match(screen.getByTestId('clue-rollup').textContent, /Clues found: 1 of 2.*✓ Ralso's journal, ○ Ledger/)
})

test('save shape: clue payload and the run’s found', () => {
  const input = toEncounterInput({ name: 'E', content: [clue], found: ['k1'] })
  assert.deepEqual(input.content[0].clue, { name: "Ralso's journal", text: 'Names Pratchett', check: { skill: 'Perception', dc: 18 }, after: ['e24', 'self'] })
  assert.deepEqual(input.found, ['k1'])
})

test('module: the needs-first picker groups the module by chapter, own chapter first, rooms in order', () => {
  const chapters = [{ id: 'c1', name: 'Chapter 1' }, { id: 'c4', name: 'Chapter 4: The Murder Hotel' }]
  const sibs = [{ id: 'b7', name: 'B7', chapter_id: 'c1' }, { id: 'e10', name: 'E10', chapter_id: 'c4' }, { id: 'e2', name: 'E2', chapter_id: 'c4' }, { id: 'x', name: 'Loose' }]
  render(
    <EncounterContent content={[{ id: 'k', type: 'clue', clue: { name: 'n' } }]} entryOf={() => null} released={false} siblings={sibs} chapters={chapters} chapterId="c4" selfId="self" play={false}
      onOpenEncounter={() => {}} onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} />,
  )
  const groups = [...screen.getByLabelText('add an encounter this clue needs first').querySelectorAll('optgroup')]
  assert.deepEqual(groups.map((g) => `${g.label}: ${[...g.children].map((o) => o.textContent).join(' ')}`), ['Chapter 4: The Murder Hotel: E2 E10', 'Chapter 1: B7', 'Unsorted: Loose'])
})
