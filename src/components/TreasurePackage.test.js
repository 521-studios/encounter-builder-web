import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import TreasurePackage from './TreasurePackage.jsx'
import { activeEncounter, contentInput, packagePatch, pendingRewards, toEncounterInput, treasureMoving, withRolls } from '../model.js'

afterEach(() => cleanup())

const entries = { 'Items:1': { name: 'Dart' }, 'Items:2': { name: 'Idol' } }
const entryOf = (id) => entries[id] || null
const content = [
  { id: 't1', type: 'treasure', treasure: { ref: { game_id: 'Items:1' }, qty: 30, state: 'intact' } },
  { id: 'c1', type: 'coin', coin: { gp: 5 } },
  { id: 'p1', type: 'pool', pool: { name: 'Altar', gate: { skill: 'Perception', dc: 18 } } },
  { id: 't2', type: 'treasure', treasure: { ref: { game_id: 'Items:2' }, qty: 1, state: 'intact' } },
  { id: 'c2', type: 'coin', coin: { gp: 50 } },
]

// Renders the package and returns a getter for the content the last onChange sent.
function setup(c = content) {
  let last = c
  const utils = render(
    <TreasurePackage content={c} entryOf={entryOf} onChange={(n) => (last = n)} onRelease={() => {}} />,
  )
  return { ...utils, last: () => last }
}

test('treasureMoving mirrors the API: qty_moving capped, else intact=all, pruned=none', () => {
  assert.equal(treasureMoving({ qty: 3 }), 3)
  assert.equal(treasureMoving({ qty: 3, state: 'consumed' }), 0)
  assert.equal(treasureMoving({ qty: 30, state: 'destroyed', qty_moving: 18 }), 18)
  assert.equal(treasureMoving({ qty: 2, qty_moving: 9 }), 2)
})

test('partial qty needs a reason + note before Release is enabled', () => {
  const s = setup()
  fireEvent.change(screen.getByLabelText('Dart moving'), { target: { value: '18' } })
  const t1 = s.last().find((c) => c.id === 't1').treasure
  assert.equal(t1.qty_moving, 18)
  cleanup()
  const withShort = content.map((c) => (c.id === 't1' ? { ...c, treasure: { ...t1 } } : c))
  setup(withShort)
  assert.match(screen.getByTestId('package-todo').textContent, /1 exclusion needs/)
  assert.equal(screen.getByRole('button', { name: /Release to party/ }).disabled, true)
  cleanup()
  const reasoned = content.map((c) =>
    c.id === 't1' ? { ...c, treasure: { ...t1, state: 'destroyed', state_note: '12 broke' } } : c,
  )
  setup(reasoned)
  assert.equal(screen.queryByTestId('package-todo'), null)
  assert.equal(screen.getByRole('button', { name: /Release to party/ }).disabled, false)
})

test('raising qty back to full clears the exclusion', () => {
  const short = content.map((c) =>
    c.id === 't1' ? { ...c, treasure: { ...c.treasure, qty_moving: 18, state: 'destroyed', state_note: 'x' } } : c,
  )
  const s = setup(short)
  fireEvent.change(screen.getByLabelText('Dart moving'), { target: { value: '30' } })
  const t1 = s.last().find((c) => c.id === 't1').treasure
  assert.equal(t1.qty_moving, undefined)
  assert.equal(t1.state, 'intact')
})

test('an unfound gated pool leaves its loot + coin behind and totals coins moving vs excluded', () => {
  const unfound = content.map((c) => (c.id === 'p1' ? { ...c, pool: { ...c.pool, not_found: true } } : c))
  setup(unfound)
  assert.equal(screen.getByLabelText('Idol moving').value, '0')
  assert.equal(screen.getByLabelText('Idol moving').disabled, true)
  assert.match(screen.getByTestId('package-coins').textContent, /5 gp moving · 50 gp excluded/)
  assert.equal(screen.queryByTestId('package-todo'), null) // pool-not-found needs no per-line note
})

test('a pool still marked not found after the module drops its check keeps its loot back, and can be found again', () => {
  const s = setup(content.map((c) => (c.id === 'p1' ? { ...c, pool: { name: 'Altar', not_found: true } } : c)))
  assert.equal(screen.getByLabelText('Idol moving').value, '0')
  assert.equal(screen.getByTestId('package-pool').textContent, 'Altarfound')
  fireEvent.click(screen.getByLabelText('Altar found'))
  assert.equal(s.last().find((c) => c.id === 'p1').pool.not_found, false)
})

test('the found toggle and coin exclusion write not_found / coin state, and contentInput keeps them', () => {
  const s = setup()
  fireEvent.click(screen.getByLabelText('Altar found'))
  let next = s.last()
  assert.equal(next.find((c) => c.id === 'p1').pool.not_found, true)
  cleanup()
  const s2 = setup()
  fireEvent.click(screen.getByLabelText('5 gp moving'))
  next = s2.last()
  const coin = next.find((c) => c.id === 'c1').coin
  assert.equal(coin.state, 'consumed')
  const sent = contentInput({ content: [...next.filter((c) => c.id !== 'p1'), { id: 'p1', type: 'pool', pool: { name: 'Altar', gate: { skill: 'Perception', dc: 18 }, not_found: true } }] })
  assert.deepEqual(sent.find((c) => c.id === 'c1').coin, { gp: 5, state: 'consumed' })
  assert.equal(sent.find((c) => c.id === 'p1').pool.not_found, true)
})

// 77l2: each creature is a treasure source.
const mitflits = [
  { id: 'm1', type: 'monster', monster: { ref: { game_id: 'Monsters:1' }, count: 2, nickname: 'Mitflit' } },
  { id: 's1', type: 'treasure', treasure: { ref: { game_id: 'Items:1' }, qty: 1, from_creature: 'm1:1' } },
  { id: 's2', type: 'treasure', treasure: { ref: { game_id: 'Items:2' }, qty: 1, from_creature: 'm1:2' } },
  { id: 'gone', type: 'treasure', treasure: { ref: { game_id: 'Items:1' }, qty: 4, from_creature: 'm1:9' } },
]

test('gear of a creature not killed stays behind without a note; a killed one moves', () => {
  let last = mitflits
  render(
    <TreasurePackage content={mitflits} entryOf={entryOf} kills={{ 'm1:1': { killed: true } }} onChange={(n) => (last = n)} onRelease={() => {}} />,
  )
  const items = screen.getAllByTestId('package-item')
  assert.equal(items[0].querySelector('input').value, '1') // Mitflit #1 killed
  assert.equal(items[1].querySelector('input').value, '0') // Mitflit #2 alive
  assert.match(screen.getByTestId('package-not-killed').textContent, /from Mitflit #2, not killed: left behind/)
  assert.match(items[0].textContent, /Dart, from Mitflit #1$/) // the carrier shows on a moving line too
  assert.doesNotMatch(items[2].textContent, /from/)
  assert.equal(items[2].querySelector('input').value, '4') // dangling source: ordinary treasure
  assert.equal(screen.queryByTestId('package-todo'), null) // the default needs no note
  assert.equal(screen.getByRole('button', { name: 'Release to party' }).disabled, false)

  // The GM can still send it: an explicit qty_moving overrides the default.
  fireEvent.change(items[1].querySelector('input'), { target: { value: '1' } })
  assert.equal(last.find((c) => c.id === 's2').treasure.qty_moving, 1)
})

test('setting not-killed gear back to 0 returns it to the live default', () => {
  let last
  const c = mitflits.map((x) => (x.id === 's2' ? { ...x, treasure: { ...x.treasure, qty_moving: 1 } } : x))
  render(<TreasurePackage content={c} entryOf={entryOf} kills={{}} onChange={(n) => (last = n)} onRelease={() => {}} />)
  fireEvent.change(screen.getAllByTestId('package-item')[1].querySelector('input'), { target: { value: '0' } })
  assert.equal(last.find((x) => x.id === 's2').treasure.qty_moving, undefined)
})

// 5nf0: the degree the party rolled on a variable-value line.
const harvested = (over = {}) => [
  { id: 'h', type: 'treasure', treasure: { ref: { game_id: 'Items:1' }, qty: 2, state: 'intact', value_tiers: { success: 4000, crit_failure: 0 }, ...over } },
]

test('a variable-value line offers only its set tiers, saves the pick, and never blocks release', () => {
  const s = setup(harvested())
  const pick = screen.getByLabelText('Dart check result')
  assert.deepEqual([...pick.options].map((o) => o.value), ['', 'success', 'crit_failure'])
  assert.match(pick.options[1].textContent, /40 gp each/)
  assert.equal(pick.value, '')
  assert.equal(screen.getByRole('button', { name: 'Release to party' }).disabled, false)
  fireEvent.change(pick, { target: { value: 'crit_failure' } })
  assert.equal(contentInput({ content: s.last() })[0].treasure.value_degree, 'crit_failure')
  cleanup()
  const picked = setup(harvested({ value_degree: 'success' }))
  fireEvent.change(screen.getByLabelText('Dart check result'), { target: { value: '' } })
  assert.equal(picked.last()[0].treasure.value_degree, undefined)
})

test('no check result on a plain line or one that stays behind; a pick whose tier is gone reads as none', () => {
  setup()
  assert.equal(screen.queryByLabelText('Dart check result'), null)
  cleanup()
  setup(harvested({ qty_moving: 0, state: 'destroyed', state_note: 'x' }))
  assert.equal(screen.queryByLabelText('Dart check result'), null)
  cleanup()
  setup(harvested({ value_degree: 'failure' }))
  assert.equal(screen.getByLabelText('Dart check result').value, '')
})

test('the default names the normal price when it is known', () => {
  setup(harvested())
  assert.equal(screen.getByLabelText('Dart check result').options[0].textContent, 'no check result: normal price') // no price data
  cleanup()
  setup(harvested({ ref: { json: { name: 'Gland', value_cp: 500 } } }))
  assert.equal(screen.getByLabelText('Gland check result').options[0].textContent, 'no check result: 5 gp each')
})

// 6jz2: rolled loot and a rolled creature's gear close out like any other line, and the
// choices live on the roll. Same shape as the API's TestRollOutcomes.
const rolledRoom = () => ({
  name: 'Vault',
  content: [
    { id: 'p', type: 'pool', pool: { name: 'Cache' } },
    { id: 't', type: 'table', table: { name: 'Hoard', die: 'd2', rows: [
      { min: 1, max: 1, treasure: { ref: { game_id: 'Items:2' }, qty: 3, value_tiers: { failure: 200 } } },
      { min: 2, max: 2, monster: { ref: { game_id: 'Monsters:1' }, nickname: 'Orc', count: 2, loadout: [{ ref: { game_id: 'Items:1' }, qty: 2 }] } },
    ] } },
    { id: 'after', type: 'coin', coin: { gp: 1 } },
  ],
  rolled: { t: [{ id: 'a', value: 1 }, { id: 'o', value: 2 }, { id: 'gap', value: 9 }] },
})

test('withRolls places rolled loot after its table and rolled gear before the first pool, as the API does', () => {
  assert.deepEqual(withRolls(rolledRoom()).content.map((c) => c.id), ['t/o/gear1.0', 't/o/gear2.0', 'p', 't', 't/a', 't/o', 'after'])
  const plain = { content: [] }
  assert.equal(withRolls(plain), plain)
})

test('close-out choices on rolled lines save on their roll, read back, and clear', () => {
  let enc = rolledRoom()
  const show = () => {
    cleanup()
    const live = activeEncounter(withRolls(enc))
    render(<TreasurePackage content={live.content} entryOf={entryOf} kills={{}} onChange={(rows) => (enc = { ...enc, ...packagePatch(enc, rows) })} onRelease={() => {}} />)
  }
  show()
  assert.match(screen.getAllByTestId('package-not-killed')[0].textContent, /from Orc #1, not killed/)
  fireEvent.change(screen.getByLabelText('Idol check result'), { target: { value: 'failure' } })
  show()
  fireEvent.change(screen.getByLabelText('Dart, from Orc #2 moving'), { target: { value: '1' } })
  show()
  assert.equal(screen.getByLabelText('Idol check result').value, 'failure')
  assert.equal(screen.getByLabelText('Dart, from Orc #2 moving').value, '1')
  assert.deepEqual(toEncounterInput(enc).rolled.t, [
    { id: 'a', value: 1, outcomes: { loot: { value_degree: 'failure' } } },
    { id: 'o', value: 2, outcomes: { 'gear2.0': { qty_moving: 1 } } },
    { id: 'gap', value: 9 },
  ])
  assert.deepEqual(enc.content, rolledRoom().content) // the table itself is untouched
  fireEvent.change(screen.getByLabelText('Idol check result'), { target: { value: '' } })
  assert.deepEqual(enc.rolled.t[0], { id: 'a', value: 1 })
})

test('a rolled line not earned yet is pending and keeps its choices', () => {
  const enc = rolledRoom()
  enc.content[1].if_resolved = ['r']
  enc.rolled.t[0].outcomes = { loot: { qty_moving: 1 } }
  const rows = activeEncounter(withRolls(enc)).content
  assert.equal(rows.some((c) => c.id === 't/a'), false)
  assert.equal(pendingRewards(withRolls(enc)).some((c) => c.id === 't/a'), true)
  assert.deepEqual(packagePatch(enc, rows).rolled, enc.rolled)
})

test('withRolls takes play state only from the roll, and lists gear the API would release', () => {
  const enc = rolledRoom()
  enc.content[1].table.rows[0].treasure.state = 'consumed'
  enc.content[1].table.rows[1].monster.loadout = [{ ref: { game_id: '' }, qty: 1 }, { ref: { json: { name: 'Totem' } }, qty: 1 }]
  const rows = withRolls(enc).content
  assert.equal(rows.find((c) => c.id === 't/a').treasure.state, undefined)
  assert.deepEqual(rows.filter((c) => c.id.startsWith('t/o/')).map((c) => c.id), ['t/o/gear1.1', 't/o/gear2.1'])
})
