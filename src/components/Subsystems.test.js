import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { sortedThresholds } from './Subsystems.jsx'
import { toEncounterInput, emptyContentItem, CONTENT_SECTIONS } from '../model.js'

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
  assert.ok(screen.getByText('Crit success +2 · Success +1 · Crit failure \u22121'))
  assert.ok(screen.getByText(/: Acrobatics DC 18 or Athletics DC 20/))
  const rows = [...document.querySelectorAll('.rolltable tbody tr')]
  assert.deepEqual(rows.map((r) => r.textContent), ['4Phinick drops the map (reached)', '8Phinick is caught'])
  assert.deepEqual(rows.map((r) => r.className), ['rolled', ''])
  assert.deepEqual(sortedThresholds([{ points: 3 }, { points: 1 }, { points: 3 }]).map((t) => t.points), [1, 3, 3])
})

test('run: a negative threshold is reached going down, a positive one going up', () => {
  const rep = { id: 's1', type: 'subsystem', subsystem: { kind: 'reputation', name: 'Guild', text: 'One.\n\nTwo.',
    obstacles: [{ name: 'Gate', points: 1 }], thresholds: [{ points: 15, text: 'Admired' }, { points: 5, text: 'Liked' }, { points: -5, text: 'Disliked' }, { points: -15, text: 'Hated' }] } }
  const reached = (n) => {
    cleanup()
    mount({ play: true, content: [rep], points: { s1: n } })
    return [...document.querySelectorAll('.rolltable tbody tr.rolled')].map((r) => r.cells[1].textContent)
  }
  assert.deepEqual(reached(0), [])
  assert.deepEqual(reached(-5), ['Disliked (reached)'])
  assert.deepEqual(reached(-15), ['Hated (reached)', 'Disliked (reached)'])
  assert.deepEqual(reached(5), ['Liked (reached)'])
  assert.ok(screen.getByText(/\(1 point\)$/))
  assert.deepEqual([...document.querySelectorAll('.wiki-markdown p')].map((p) => p.textContent), ['One.', 'Two.']) // printed rules keep their paragraphs
})

test('run: a released encounter shows the tally but moves nothing', () => {
  mount({ play: true, points: { s1: 2 }, released: true })
  assert.equal(screen.queryByRole('button', { name: 'one point more' }), null)
  assert.equal(screen.queryByLabelText('Chasing Phinick points'), null)
  assert.ok([...document.querySelectorAll('p')].some((p) => p.textContent === 'Points 2'))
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
  fireEvent.click(screen.getByRole('button', { name: '+ check on obstacle 1' }))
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
    obstacles: [{ name: 'Crowd', checks: [{ skill: 'Acrobatics', dc: 18 }, { skill: '', dc: 5 }] }], // a DC-only check is the GM's
    thresholds: [{ points: 6, text: 'caught' }, { points: 3 }],
  })
  assert.deepEqual(input.points, { s1: -1 })
  assert.deepEqual(emptyContentItem('subsystem').subsystem, { name: '', kind: '', obstacles: [], thresholds: [] })
})

test('run: typing keeps what is half-typed and saves only whole numbers', () => {
  const calls = []
  mount({ play: true, points: {}, onPoints: (p) => calls.push(p) })
  const box = screen.getByLabelText('Chasing Phinick points')
  assert.equal(box.value, '0') // no tally yet reads as 0
  for (const v of ['', '-', '2.5']) {
    fireEvent.change(box, { target: { value: v } })
    assert.equal(box.value, v === '-' ? '' : v) // jsdom number inputs drop a lone '-'
  }
  assert.equal(calls.length, 0)
  assert.equal(screen.getByRole('status').textContent, 'Whole numbers only; still 0.')
  fireEvent.change(box, { target: { value: '-2' } })
  assert.deepEqual(calls, [{ s1: -2 }])
  assert.equal(screen.queryByRole('status'), null)
  fireEvent.change(box, { target: { value: '2.5' } })
  fireEvent.blur(box)
  assert.equal(box.value, '0') // blur drops the draft back to the saved tally
  fireEvent.change(box, { target: { value: '2.5' } })
  fireEvent.click(screen.getByRole('button', { name: 'one point more' }))
  assert.equal(box.value, '0') // so does a step (the stub never saves, so it's still 0)
  assert.deepEqual(calls.at(-1), { s1: 1 })
})

test('run: a typed 0 shows; a nameless subsystem and obstacle text read sensibly', () => {
  const zero = { ...sub, subsystem: { ...sub.subsystem, name: '', obstacles: [{ name: 'Gate', text: 'A locked gate.', points: 0, checks: [{ skill: 'Thievery', dc: 0 }] }] } }
  mount({ play: true, content: [zero] })
  assert.ok(screen.getByText('Unnamed subsystem'))
  assert.ok(screen.getByText(/\(0 points\): Thievery$/)) // PF2 has no DC 0: a blank DC saves as 0 and reads as none
  assert.ok(screen.getByText('A locked gate.'))
})

test('module: edits land on the right obstacle, check and threshold; removes take the right one', () => {
  const two = { ...sub, subsystem: { ...sub.subsystem, obstacles: [...sub.subsystem.obstacles, { name: 'Rooftops', checks: [] }] } }
  const sets = []
  const confirm = window.confirm
  window.confirm = () => true
  mount({ play: false, content: [two], onSetItem: (id, f) => sets.push(f.subsystem) })
  fireEvent.change(screen.getByLabelText('obstacle 1 check 2 skill'), { target: { value: 'Stealth' } })
  assert.deepEqual(sets.at(-1).obstacles[0].checks.map((c) => c.skill), ['Acrobatics', 'Stealth'])
  fireEvent.change(screen.getByLabelText('obstacle 1 check 1 DC'), { target: { value: '19' } })
  assert.equal(sets.at(-1).obstacles[0].checks[0].dc, 19)
  fireEvent.change(screen.getByLabelText('obstacle 2 points'), { target: { value: '3' } })
  assert.equal(sets.at(-1).obstacles[1].points, 3)
  fireEvent.change(screen.getByLabelText('obstacle 2 text'), { target: { value: 'Slick tiles' } })
  assert.equal(sets.at(-1).obstacles[1].text, 'Slick tiles')
  fireEvent.click(screen.getByRole('button', { name: '+ check on obstacle 2' }))
  assert.deepEqual(sets.at(-1).obstacles.map((o) => o.checks.length), [2, 1])
  fireEvent.change(screen.getByLabelText('threshold 2 outcome'), { target: { value: 'map dropped' } })
  assert.equal(sets.at(-1).thresholds[1].text, 'map dropped')
  fireEvent.click(screen.getByRole('button', { name: 'Remove obstacle 1 check 1' }))
  assert.deepEqual(sets.at(-1).obstacles[0].checks.map((c) => c.skill), ['Athletics'])
  fireEvent.click(screen.getByRole('button', { name: 'Remove obstacle 1' }))
  assert.deepEqual(sets.at(-1).obstacles.map((o) => o.name), ['Rooftops'])
  fireEvent.click(screen.getByRole('button', { name: 'Remove threshold 1' }))
  assert.deepEqual(sets.at(-1).thresholds.map((t) => t.points), [4])
  window.confirm = confirm
  assert.ok(CONTENT_SECTIONS.find((x) => x.label === 'Challenges').types.includes('subsystem'))
})

test('module: a threshold with text but no points says it counts as 0', () => {
  mount({ play: false, content: [{ ...sub, subsystem: { ...sub.subsystem, thresholds: [{ points: '', text: 'caught' }, { points: 3, text: 'x' }, { points: '', text: '' }] } }] })
  assert.equal(screen.getAllByText('No points set: it counts as 0.').length, 1) // only the row with text and no points
})

test('save: rules, obstacle text and points ride; a DC-only check stays; an empty threshold drops', () => {
  const s = { ...sub, subsystem: { name: 'P', text: ' Run! ', obstacles: [{ name: 'Gate', text: ' locked ', points: 0, checks: [{ skill: '', dc: '15' }, { skill: '', dc: '' }, { skill: 'Perception', dc: '' }] }],
    thresholds: [{ points: '', text: '' }, { points: '', text: 'caught' }] } }
  const out = toEncounterInput({ name: 'A1', content: [s] }).content[0].subsystem
  assert.equal(out.text, 'Run!')
  assert.deepEqual(out.obstacles, [{ name: 'Gate', text: 'locked', points: 0, checks: [{ skill: '', dc: 15 }, { skill: 'Perception', dc: 0 }] }])
  assert.deepEqual(out.thresholds, [{ points: 0, text: 'caught' }])
})
