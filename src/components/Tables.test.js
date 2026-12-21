import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { rollDie, rangeLabel, rowFor } from './Tables.jsx'
import { toEncounterInput } from '../model.js'

afterEach(() => cleanup())

// gql1.5: a table authors in a module, rolls in a run; rolled creatures take kills.
const gob = { ref: { game_id: 'gob' }, count: 2, adjustment: 'none', nickname: 'Goblin', loadout: [] }
const table = { id: 't1', type: 'table', table: { name: 'Wandering', die: 'd6', rows: [{ min: 1, max: 3, text: 'Wind gusts' }, { min: 4, max: 6, text: 'Goblins', monster: gob }] } }
const mount = (props) =>
  render(
    <EncounterContent content={[table]} entryOf={() => null} released={false} siblings={[]} selfId="self" onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} {...props} />,
  )

test('dice: NdM and d%, book-style ranges', () => {
  assert.equal(rollDie('d6', () => 0), 1)
  assert.equal(rollDie('2d6', () => 0.999), 12)
  assert.equal(rollDie('d%', () => 0.5), 51)
  assert.equal(rollDie('a d6 or two'), null)
  assert.equal(rangeLabel({ min: 1, max: 5 }, 'd%'), '01–05')
  assert.equal(rangeLabel({ min: 6, max: 6 }, 'd6'), '6')
  assert.equal(rowFor(table.table.rows, 5), 1)
  assert.equal(rowFor([{ min: 1, max: 2 }, { min: 5, max: 6 }], 3), -1) // a gap
})

test('run: Roll records the row the die landed on', () => {
  const calls = []
  mount({ play: true, rolled: {}, onRolled: (r) => calls.push(r) })
  fireEvent.click(screen.getByRole('button', { name: 'Roll d6' }))
  assert.equal(calls.length, 1)
  const [roll] = calls[0].t1
  assert.ok(roll.id && !roll.id.includes('/'))
  assert.ok([0, 1].includes(roll.row))
})

test('run: mark a physical roll; a rolled creature row is highlighted, takes kills, and can be undone', () => {
  const calls = []
  const kills = []
  const { rerender } = mount({ play: true, rolled: {}, onRolled: (r) => calls.push(r) })
  fireEvent.click(screen.getByRole('button', { name: 'mark row 4–6 rolled' }))
  assert.equal(calls[0].t1[0].row, 1)
  rerender(
    <EncounterContent content={[table]} entryOf={() => null} released={false} siblings={[]} selfId="self" onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}}
      play rolled={{ t1: [{ id: 'r1', row: 1 }] }} onRolled={(r) => calls.push(r)} onKill={(k, on) => kills.push([k, on])} />,
  )
  assert.match(screen.getByText(/^Goblins/).closest('tr').className, /rolled/)
  fireEvent.click(screen.getAllByTestId('monster-kills')[0].querySelector('input'))
  assert.equal(kills[0][0], 't1/r1:1') // the API's rolled item key
  const confirm = window.confirm
  window.confirm = () => true
  fireEvent.click(screen.getByRole('button', { name: /remove roll 4–6/i }))
  window.confirm = confirm
  assert.deepEqual(calls.at(-1), {})
})

test('save: the table and its rows go out; rolls are the run\'s play state', () => {
  const input = toEncounterInput({ name: 'A1', content: [table], rolled: { t1: [{ id: 'r1', row: 1 }] } })
  const t = input.content[0]
  assert.equal(t.table.die, 'd6')
  assert.deepEqual(t.table.rows[0], { min: 1, max: 3, text: 'Wind gusts' })
  assert.equal(t.table.rows[1].monster.ref.game_id, 'gob')
  assert.deepEqual(input.rolled, { t1: [{ id: 'r1', row: 1 }] })
})

test('module: + row starts after the last row', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  fireEvent.click(screen.getByRole('button', { name: '+ row' }))
  assert.deepEqual(sets[0].table.rows.at(-1), { min: 7, max: 7, text: '' })
})
