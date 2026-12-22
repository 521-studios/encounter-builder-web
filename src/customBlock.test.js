import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { customBlock, customField, setCustomField, customBlockEmpty, customCreaturesLeftOut, isCustomRef } from './model.js'
import MonsterLine from './components/MonsterLine.jsx'
import HazardLine from './components/HazardLine.jsx'

afterEach(() => cleanup())
const noop = () => {}

test('customBlock: pfsrd2-shaped per the ruling (no ids, sources [], no marker)', () => {
  const c = customBlock('monster')
  assert.equal(c['game-obj'], 'Monsters')
  assert.equal(c.type, 'creature')
  assert.deepEqual(c.sources, [])
  for (const k of ['game-id', 'aonid', 'entry-id', 'custom']) assert.ok(!(k in c), k)
  assert.equal(customBlock('hazard')['game-obj'], 'Hazards')
  assert.equal(customBlock('affliction').type, 'affliction')
  assert.ok(isCustomRef({ json: c }))
  assert.ok(!isCustomRef({ base: { game_id: 'x' }, json: c }))
})

test('setCustomField writes where the catalog keeps it and keeps unknown fields', () => {
  let j = { ...customBlock('monster'), extra: 1, stat_block: { type: 'stat_block', name: '', defense: { ac: { value: 18 } } } }
  j = setCustomField(j, 'monster', 'name', 'Mud Wight')
  j = setCustomField(j, 'monster', 'level', 3)
  j = setCustomField(j, 'monster', 'hp', 45)
  assert.equal(j.name, 'Mud Wight')
  assert.equal(j.stat_block.name, 'Mud Wight')
  assert.equal(j.stat_block.creature_type.level, 3)
  assert.deepEqual(j.stat_block.defense.hitpoints, [{ hp: 45 }])
  assert.equal(j.stat_block.defense.ac.value, 18)
  assert.equal(j.extra, 1)
  assert.equal(customField(setCustomField(j, 'monster', 'level', undefined), 'monster', 'level'), undefined)
  const a = setCustomField(customBlock('affliction'), 'affliction', 'affliction_type', 'curse')
  assert.equal(a['game-obj'], 'Curses')
  assert.equal(a.affliction.affliction_type, 'curse')
})

test('customBlockEmpty: neither name nor level', () => {
  assert.ok(customBlockEmpty(customBlock('hazard'), 'hazard'))
  assert.ok(!customBlockEmpty(setCustomField(customBlock('hazard'), 'hazard', 'level', 0), 'hazard'))
})

test('customCreaturesLeftOut mirrors the API: custom creatures without a name or integer HP', () => {
  const line = (id, ref) => ({ id, type: 'monster', monster: { ref } })
  const ok = setCustomField(setCustomField(customBlock('monster'), 'monster', 'name', 'A'), 'monster', 'hp', 10)
  const enc = {
    content: [
      line('cat', { game_id: 'gob' }),
      line('ok', { json: ok }),
      line('nohp', { json: setCustomField(customBlock('monster'), 'monster', 'name', 'B') }),
      line('frac', { json: setCustomField(ok, 'monster', 'hp', 2.5) }),
      line('noname', { json: setCustomField(ok, 'monster', 'name', '  ') }),
      { id: 'h', type: 'hazard', monster: { ref: { json: customBlock('hazard') } } },
    ],
  }
  assert.deepEqual(customCreaturesLeftOut(enc).map((c) => c.id), ['nohp', 'frac', 'noname'])
})

test('MonsterLine: "or write your own" makes a custom block, which opens on its fields', () => {
  let got
  render(<MonsterLine monster={{ ref: { game_id: '' }, count: 1 }} entryOf={() => null} onChange={(m) => (got = m)} onRemove={noop} />)
  fireEvent.click(screen.getByText('or write your own'))
  assert.ok(isCustomRef(got.ref))
  cleanup()
  let edited
  render(<MonsterLine monster={got} entryOf={() => null} onChange={(m) => (edited = m)} onRemove={noop} />)
  assert.match(document.body.textContent, /No details yet/)
  fireEvent.change(screen.getByLabelText('custom creature HP'), { target: { value: '30' } })
  assert.equal(edited.ref.json.stat_block.defense.hitpoints[0].hp, 30)
})

test('HazardLine: a released custom hazard shows its fields read-only', () => {
  const json = setCustomField(setCustomField(customBlock('hazard'), 'hazard', 'name', 'Slick Floor'), 'hazard', 'level', 1)
  render(<HazardLine hazard={{ ref: { json }, count: 1 }} entryOf={() => null} disabled onChange={noop} onRemove={noop} />)
  fireEvent.click(screen.getByRole('button', { name: /show stat block/ }))
  assert.ok(screen.getByLabelText('custom hazard name').matches(':disabled')) // via the fieldset
  assert.equal(screen.getByTestId('hazard-header-level').textContent, 'HAZARD 1')
})
