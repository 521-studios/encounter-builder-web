import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { useState } from 'react'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { rollDie, rangeLabel, rowFor, rowProblems, TableCard, TableEditor } from './Tables.jsx'
import { mergeLate } from '../mergeLate.js'
import { toEncounterInput, emptyContentItem, keyed, stripKey } from '../model.js'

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
  assert.equal(rollDie('1d6+1'), null)
  assert.equal(rollDie('300000000d6'), null) // a cap, not a hang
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
  assert.ok(roll.value >= 1 && roll.value <= 6)
})

test('run: mark a physical roll; a rolled creature row is highlighted, takes kills, and can be undone', () => {
  const calls = []
  const kills = []
  const { rerender } = mount({ play: true, rolled: {}, onRolled: (r) => calls.push(r) })
  assert.equal(screen.getByRole('button', { name: 'mark row 4–6 rolled' }).textContent, 'Mark') // an action, not a status
  fireEvent.click(screen.getByRole('button', { name: 'mark row 4–6 rolled' }))
  assert.equal(calls[0].t1[0].value, 4) // a marked row stores its min
  rerender(
    <EncounterContent content={[table]} entryOf={() => null} released={false} siblings={[]} selfId="self" onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}}
      play rolled={{ t1: [{ id: 'r1', value: 5 }] }} onRolled={(r) => calls.push(r)} onKill={(k, on) => kills.push([k, on])} />,
  )
  assert.match(screen.getByRole('cell', { name: /^Goblins/ }).closest('tr').className, /rolled/)
  fireEvent.click(screen.getAllByTestId('monster-kills')[0].querySelector('input'))
  assert.equal(kills[0][0], 't1/r1:1') // the API's rolled item key
  const confirm = window.confirm
  window.confirm = () => true
  fireEvent.click(screen.getByRole('button', { name: /remove roll 4–6/i }))
  window.confirm = confirm
  assert.deepEqual(calls.at(-1), {})
})

test('save: the table and its rows go out; rolls are the run\'s play state', () => {
  const input = toEncounterInput({ name: 'A1', content: [table], rolled: { t1: [{ id: 'r1', value: 5 }] } })
  const t = input.content[0]
  assert.equal(t.table.die, 'd6')
  assert.deepEqual(t.table.rows[0], { min: 1, max: 3, text: 'Wind gusts' })
  assert.equal(t.table.rows[1].monster.ref.game_id, 'gob')
  assert.deepEqual(input.rolled, { t1: [{ id: 'r1', value: 5 }] })
})

test('module: + row starts after the last row', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  fireEvent.click(screen.getByRole('button', { name: '+ row' }))
  assert.deepEqual(stripKey(sets[0].table.rows.at(-1)), { min: 7, max: 7, text: '' })
})

const card = (props) => render(<TableCard table={table.table} itemId="t1" rolls={[]} onRolls={() => {}} {...props} />)

test('run: Roll stores the die value; a gap is stored too and shows no row', () => {
  const calls = []
  card({ random: () => 0.99, onRolls: (r) => calls.push(r) }) // d6 → 6 → row 4–6
  fireEvent.click(screen.getByRole('button', { name: 'Roll d6' }))
  assert.equal(calls[0][0].value, 6)
  cleanup()
  card({ table: { ...table.table, rows: [{ min: 1, max: 2 }, { min: 5, max: 6 }] }, random: () => 0.4, onRolls: (r) => calls.push(r) }) // 3: a gap
  fireEvent.click(screen.getByRole('button', { name: 'Roll d6' }))
  assert.equal(calls[1][0].value, 3)
  cleanup()
  card({ table: { ...table.table, rows: [{ min: 1, max: 2 }, { min: 5, max: 6 }] }, rolls: [{ id: 'g', value: 3 }] })
  assert.ok(screen.getByText('Rolled 3: no row covers it.'))
  assert.equal(document.querySelectorAll('tr.rolled').length, 0)
})

test('run: a die EB can\'t roll asks for a physical roll; a roll no row covers stays undoable', () => {
  card({ table: { ...table.table, die: 'd6+1' }, rolls: [{ id: 'old', value: 9 }] })
  assert.equal(screen.queryByRole('button', { name: /^Roll/ }), null)
  assert.ok(screen.getByText(/Roll d6\+1 and mark the row/))
  assert.ok(screen.getByText('Rolled 9: no row covers it.'))
  const confirm = window.confirm
  window.confirm = () => true
  const calls = []
  cleanup()
  card({ rolls: [{ id: 'old', value: 9 }, { id: 'ok', value: 1 }], onRolls: (r) => calls.push(r) })
  fireEvent.click(screen.getByRole('button', { name: 'Remove roll of 9' }))
  window.confirm = confirm
  assert.deepEqual(calls[0], [{ id: 'ok', value: 1 }])
})

test('module: a cleared from/to stays empty while typing; + row still follows it', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  fireEvent.change(screen.getByLabelText('row 2 to'), { target: { value: '' } })
  assert.equal(sets[0].table.rows[1].max, '')
  cleanup()
  mount({ play: false, onSetItem: (id, f) => sets.push(f), content: [{ ...table, table: { ...table.table, rows: [{ min: 1, max: '' }] } }] })
  fireEvent.click(screen.getByRole('button', { name: '+ row' }))
  assert.deepEqual(stripKey(sets.at(-1).table.rows.at(-1)), { min: 1, max: 1, text: '' })
})

test('save: rows are rounded and trimmed; an item row sends its treasure; a new table starts with a row', () => {
  const t = { ...table, table: { ...table.table, rows: [{ min: '', max: 2.6, text: '  gusts ' }, { min: 3, max: 3, treasure: { ref: { game_id: 'gem' }, qty: 1 } }] } }
  const rows = toEncounterInput({ name: 'A1', content: [t] }).content[0].table.rows
  assert.deepEqual(rows[0], { min: 0, max: 3, text: 'gusts' })
  assert.equal(rows[1].treasure.ref.game_id, 'gem')
  assert.equal(rows[1].monster, undefined)
  assert.deepEqual(emptyContentItem('table').table.rows.map(stripKey), [{ min: 1, max: 1, text: '' }])
})

test('module: switching a row to an item swaps its payload; bad rows warn without blocking', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push(f) })
  fireEvent.change(screen.getByLabelText('row 2 result'), { target: { value: 'item' } })
  const row = sets[0].table.rows[1]
  assert.equal(row.monster, undefined)
  assert.ok(row.treasure)
  assert.deepEqual(rowProblems([{ min: 1, max: 4 }, { min: 3, max: 6 }, { min: 9, max: 8 }]), [
    'Rows 1–4 and 3–6 overlap; a roll of 3 lands on the first.',
    'Row 9–8 runs backwards; no roll lands on it.',
  ])
  assert.deepEqual(rowProblems([{ min: 1, max: 1.4 }, { min: 1.45, max: 3 }]), ['Rows 1 and 1–3 overlap; a roll of 1 lands on the first.']) // judged as saved
  assert.deepEqual(rowProblems([{ min: 1, max: 4 }, { min: 3, max: 1 }]), ['Row 3–1 runs backwards; no roll lands on it.']) // covers nothing, so no overlap
  assert.deepEqual(rowProblems([{ min: 9, max: 8 }, { min: 8, max: 9 }]), ['Row 9–8 runs backwards; no roll lands on it.']) // nor when it comes first
  assert.deepEqual(rowProblems([{ min: 3, max: 6 }, { min: 1, max: 4 }]), ['Rows 3–6 and 1–4 overlap; a roll of 3 lands on the first.'])
  assert.deepEqual(rowProblems([{ min: 1, max: 5 }, { min: 3, max: 9 }], 'd%'), ['Rows 01–05 and 03–09 overlap; a roll of 3 lands on the first.'])
  cleanup()
  mount({ play: false, content: [{ ...table, table: { ...table.table, die: 'd%', rows: [{ min: 1, max: 4 }, { min: 3, max: 6 }] } }] })
  assert.equal(screen.getByRole('status').textContent, 'Rows 01–04 and 03–06 overlap; a roll of 3 lands on the first.')
})

// rfvm: rows have no id, so the editor keeps each row's view and late changes with its row.
const SCROLL = { name: 'Magic Scroll', stat_block: { spell_slots: { holder: 'scroll' } } }
async function scrollRows() {
  const realFetch = globalThis.fetch
  const realConfirm = window.confirm
  let finish
  const reply = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })
  globalThis.fetch = async (url) => {
    if (/\/apply\//.test(url)) return new Promise((done) => (finish = () => done(reply({ item: { ...SCROLL, stat_block: { spell_slots: { spell: { name: 'Mending', rank: 1 } } } }, applied: 'Mending', patches: [] }))))
    if (/\/eligible/.test(url)) return reply({ item: SCROLL, spells: { holder: 'scroll' } })
    if (/suggest/.test(url)) return reply([{ game_id: 'mending', name: 'Mending', type: 'spells', level: 1 }])
    return reply(SCROLL)
  }
  window.confirm = () => true
  let rows
  let table
  const Editor = () => {
    const [t, setT] = useState(() => keyed({ content: [{ id: 't1', type: 'table', table: { die: 'd6', rows: ['a', 'b', 'c'].map((text, i) => ({ min: i, max: i, text, treasure: { ref: { game_id: 'scroll' }, qty: 1 } })) } }] }).content[0].table)
    rows = t.rows
    table = t
    return <TableEditor table={t} itemId="t1" onChange={(next) => setT((now) => (now === t ? next : mergeLate(t, next, now)))} />
  }
  render(<Editor />)
  const texts = () => screen.getAllByPlaceholderText('The printed result')
  await waitFor(() => assert.equal(screen.getAllByTestId('customize-item').length, 3))
  return {
    texts,
    summary: () => rows.map((r) => r.text + (r.treasure?.ref.modifications?.length ? '+spell' : '')),
    addSpell: async (row) => {
      fireEvent.click(screen.getAllByTestId('customize-item')[row])
      await waitFor(() => assert.ok(document.querySelector('.ItemSlotPicker__spell-input')))
      fireEvent.change(document.querySelector('.ItemSlotPicker__spell-input'), { target: { value: 'mending' } })
      fireEvent.click(await screen.findByTestId('apply-spell'))
      await waitFor(() => assert.ok(finish))
    },
    finish: () => act(async () => { finish(); await new Promise((r) => setTimeout(r, 20)) }),
    die: (value) => (value ? fireEvent.change(screen.getByLabelText('table die'), { target: { value } }) : table.die),
    kind: (n, value) => fireEvent.change(screen.getByLabelText(`row ${n} result`), { target: { value } }),
    change: () => fireEvent.click(screen.getAllByText('change item')[0]),
    remove: (n) => fireEvent.click(screen.getByRole('button', { name: `Remove row ${n}` })),
    restore: () => { globalThis.fetch = realFetch; window.confirm = realConfirm },
  }
}

test('module: removing a row leaves the others their own views, and a spell being added lands on its row (rfvm)', async () => {
  const t = await scrollRows()
  try {
    const [, b, c] = t.texts()
    await t.addSpell(1)
    t.remove(1)
    assert.deepEqual(t.texts(), [b, c])
    fireEvent.change(c, { target: { value: 'later' } })
    t.die('d8')
    await t.finish()
    assert.equal(t.die(), 'd8')
    assert.deepEqual(t.summary(), ['b+spell', 'later'])
  } finally {
    t.restore()
  }
})

test('module: a spell still being added to a row that is removed, or made text only, or given another item, changes nothing (rfvm)', async () => {
  for (const [act_, left] of [[(t) => t.remove(1), ['b', 'c']], [(t) => t.kind(1, 'text'), ['a', 'b', 'c']], [(t) => t.change(), ['a', 'b', 'c']]]) {
    const t = await scrollRows()
    try {
      await t.addSpell(0)
      act_(t)
      t.die('d8')
      await t.finish()
      assert.equal(t.die(), 'd8')
      assert.deepEqual(t.summary(), left)
    } finally {
      t.restore()
      cleanup()
    }
  }
})

test('module: a row added after one is removed gets its own view (rfvm)', async () => {
  const t = await scrollRows()
  const realError = console.error
  const errors = []
  console.error = (...args) => errors.push(args.join(' '))
  try {
    const [, b, c] = t.texts()
    t.remove(1)
    fireEvent.click(screen.getByText('+ row'))
    assert.deepEqual(t.texts().slice(0, 2), [b, c])
    t.remove(1)
    assert.equal(t.texts()[0], c)
    assert.deepEqual(t.summary(), ['c', ''])
    assert.deepEqual(errors.filter((e) => /same key/.test(e)), [])
  } finally {
    console.error = realError
    t.restore()
  }
})
