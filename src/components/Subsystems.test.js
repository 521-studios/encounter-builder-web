import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { sortedThresholds } from './Subsystems.jsx'
import { toEncounterInput, emptyContentItem } from '../model.js'

afterEach(() => cleanup())

// gql1.6: a subsystem is recorded in a module; a run moves a display-only tally.
const sub = {
  id: 's1',
  type: 'subsystem',
  subsystem: {
    kind: 'chase',
    name: 'Chasing Phinick',
    degrees: { critical_success: 2, success: 1, critical_failure: -1 },
    obstacles: [{ name: 'Crowded market', points: 4, checks: [{ skill: 'Acrobatics', dc: 18 }, { skill: 'Athletics', dc: 20 }] }],
    thresholds: [{ points: 8, text: 'Phinick is caught' }, { points: 4, text: 'Phinick drops the map' }],
  },
}
const mount = (props) =>
  render(
    <EncounterContent content={[sub]} entryOf={() => null} released={false} siblings={[]} selfId="self" onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} {...props} />,
  )

test('run: the tally moves by one or as typed, and can go negative', () => {
  const calls = []
  mount({ play: true, points: { s1: 0 }, onPoints: (p) => calls.push(p) })
  fireEvent.click(screen.getByRole('button', { name: 'one point less' }))
  assert.deepEqual(calls[0], { s1: -1 })
  fireEvent.click(screen.getByRole('button', { name: 'one point more' }))
  assert.deepEqual(calls[1], { s1: 1 })
  fireEvent.change(screen.getByLabelText('Chasing Phinick points'), { target: { value: '7' } })
  assert.deepEqual(calls[2], { s1: 7 })
})

test('run: the card reads like the book; thresholds sort and mark what the tally reached', () => {
  mount({ play: true, points: { s1: 4 } }) // exactly at a threshold reaches it
  assert.ok(screen.getByText('Crit success +2 · Success +1 · Crit failure -1'))
  assert.ok(screen.getByText(/: Acrobatics DC 18 or Athletics DC 20/))
  const rows = [...document.querySelectorAll('.rolltable tbody tr')]
  assert.deepEqual(rows.map((r) => r.textContent), ['4Phinick drops the map (reached)', '8Phinick is caught'])
  assert.deepEqual(rows.map((r) => r.className), ['rolled', ''])
  assert.deepEqual(sortedThresholds([{ points: 3 }, { points: 1 }, { points: 3 }]).map((t) => t.points), [1, 3, 3])
})

test('run: a released encounter shows the tally but moves nothing', () => {
  mount({ play: true, points: { s1: 2 }, released: true })
  assert.equal(screen.queryByRole('button', { name: 'one point more' }), null)
  assert.ok(screen.getByLabelText('Chasing Phinick points').disabled)
})

test('module: edits reach the row; + obstacle, + check and + threshold add one', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  fireEvent.change(screen.getByLabelText('subsystem kind'), { target: { value: 'influence' } })
  assert.equal(sets.at(-1).subsystem.kind, 'influence')
  fireEvent.change(screen.getByLabelText('Failure points'), { target: { value: '0' } })
  assert.equal(sets.at(-1).subsystem.degrees.failure, 0)
  fireEvent.change(screen.getByLabelText('Crit success points'), { target: { value: '' } })
  assert.equal('critical_success' in sets.at(-1).subsystem.degrees, false)
  fireEvent.click(screen.getByRole('button', { name: '+ check' }))
  assert.equal(sets.at(-1).subsystem.obstacles[0].checks.length, 3)
  fireEvent.click(screen.getByRole('button', { name: '+ obstacle' }))
  assert.equal(sets.at(-1).subsystem.obstacles.length, 2)
  fireEvent.click(screen.getByRole('button', { name: '+ threshold' }))
  assert.equal(sets.at(-1).subsystem.thresholds.length, 3)
  assert.ok(screen.getByText(/add a resolution/)) // how a threshold awards XP
})

test('save: trimmed and rounded, empty checks dropped, thresholds as typed; the tally rides on a run save', () => {
  const s = { ...sub, subsystem: { ...sub.subsystem, name: ' Phinick ', kind: '', degrees: { success: '1', failure: '' },
    obstacles: [{ name: 'Crowd', points: '', checks: [{ skill: ' Acrobatics ', dc: '18' }, { skill: '', dc: 5 }] }],
    thresholds: [{ points: '6.4', text: ' caught ' }, { points: 3 }] } }
  const input = toEncounterInput({ name: 'A1', content: [s], points: { s1: -1 } })
  assert.deepEqual(input.content[0].subsystem, {
    name: 'Phinick',
    degrees: { success: 1 },
    obstacles: [{ name: 'Crowd', checks: [{ skill: 'Acrobatics', dc: 18 }] }],
    thresholds: [{ points: 6, text: 'caught' }, { points: 3 }],
  })
  assert.deepEqual(input.points, { s1: -1 })
  assert.deepEqual(emptyContentItem('subsystem').subsystem, { name: '', kind: '', obstacles: [], thresholds: [] })
})
