import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply } from '@521studios/monster-lab/engine'
import { homebrewRecord, labGap, onlyTyped, opensInLab, roadMapLevel, roadMapRecord } from './labBase.js'
import { customBlock, setCustomField } from './model.js'
import { ROAD_MAPS } from '@521studios/monster-lab/roadmaps'

const stat_block = {
  creature_type: { level: 0 }, senses: { perception: { value: 0 } },
  defense: { ac: { value: 14 }, hitpoints: [{ hp: 9 }], saves: { fort: { value: 1 }, ref: { value: 1 }, will: { value: -1 } } },
  statistics: { str: 0, dex: 0, con: 0, int: -4, wis: 0, cha: 0 },
}
const hag = { name: ' Hag ', stat_block }
const row = (json, more) => ({ ref: { json }, ...more })

test('the Lab opens a published creature and a whole homebrew one', () => {
  for (const ref of [{ game_id: 'g' }, { base: { game_id: 'g' }, json: {} }, { json: hag }]) assert.equal(opensInLab({ ref }), true)
  for (const ref of [undefined, {}, { json: { name: 'Hag' } }]) assert.equal(opensInLab({ ref }), false)
})

test('what a homebrew creature lacks, by name', () => {
  assert.equal(labGap(row(hag)), null)
  assert.deepEqual(labGap(row({ stat_block: { ...stat_block, senses: {} } })), { missing: ['name', 'Perception'] })
  assert.deepEqual(labGap(row({ ...hag, text: 'é'.repeat(46 * 1024) })), { tooBig: true }, 'in bytes')
  assert.equal(labGap(row({ name: 'Hag' }, { lab_record: {} })), null, 'one changed already stays open, whatever a change took away')
})

test('the edition: as stated, else legacy with an alignment, else the module’s, else remastered', () => {
  const said = (json, edition) => homebrewRecord(row(json), edition).value.base.json.edition
  const aligned = { ...hag, stat_block: { ...stat_block, creature_type: { level: 0, traits: [{ name: 'CE', classes: ['alignment'] }] } } }
  assert.equal(said({ ...aligned, edition: 'remastered' }, 'legacy'), 'remastered')
  assert.equal(said(aligned, 'remastered'), 'legacy')
  assert.equal(said(hag, 'legacy'), 'legacy')
  assert.equal(said(hag, null), 'remastered')
})

test('a record opens with the edition it was made with, its own name and its steps, on the original', () => {
  const lab_record = { name: 'Old Meg', base: { json: hag }, steps: [{ id: 's' }] }
  const { own, value } = homebrewRecord(row({ ...hag, name: 'Elite Hag', edition: 'legacy' }, { lab_record }), 'remastered')
  assert.equal(own, hag)
  assert.deepEqual(value, { ...lab_record, base: { json: { ...hag, edition: 'legacy', schema_version: 1.4 } } })
  assert.equal(homebrewRecord(row({ ...hag, schema_version: 1.3 })).value.base.json.schema_version, 1.3)
  assert.equal(homebrewRecord(row(hag)).value.name, 'Hag')
})

// 6rxs.6
const typed = (level, hp, name = 'Hag') => {
  let json = setCustomField(customBlock('monster'), 'monster', 'name', name)
  json = setCustomField(json, 'monster', 'level', level)
  return setCustomField(json, 'monster', 'hp', hp)
}

test('only a row with nothing but a name, level and HP can start from a road map', () => {
  assert.equal(onlyTyped(typed(3, 20)), true)
  assert.equal(onlyTyped(typed(3)), true)
  assert.equal(onlyTyped({ ...typed(3), edition: 'legacy' }), false)
  assert.equal(onlyTyped(setCustomField(hag, 'monster', 'level', 3)), false, 'its AC would be lost')
  assert.deepEqual([-2, -1, 0, 24, 25, 1.5, undefined].map((l) => roadMapLevel(typed(l))), [false, true, true, true, false, false, false])
})

test('a road map’s record: the level and edition, and an HP only where the GM’s differs', () => {
  const made = (json, edition) => roadMapRecord(json, 'soldier', edition)
  const plain = made(typed(3, undefined, ' Hag '), 'legacy')
  assert.deepEqual([plain.name, plain.base, plain.steps.map((s) => s.params)], ['Hag', null, [{ road_map: 'soldier', level: 3, edition: 'legacy' }]])
  assert.equal(made(typed(3), null).steps[0].params.edition, 'remastered')
  let creature = apply(null, plain.steps[0]).creature
  assert.equal(made(typed(3, creature.stat_block.defense.hitpoints[0].hp)).steps.length, 1, 'the same HP')
  for (const hp of [0, -4]) assert.equal(made(typed(3, hp)).steps.length, 1, 'no HP at all')
  creature = null
  for (const s of made(typed(3, 77)).steps) ({ creature } = apply(creature, s)) // the set step finds its line
  assert.equal(creature.stat_block.defense.hitpoints[0].hp, 77)
  assert.equal(creature.stat_block.creature_type.level, 3)
  for (const [key] of ROAD_MAPS) assert.equal(roadMapRecord(typed(1), key).steps.length, 1, key)
})

test('a creature from a road map opens on its own record', () => {
  const lab_record = { name: 'Hag', base: null, steps: [{ id: 's' }] }
  assert.deepEqual(homebrewRecord(row(hag, { lab_record }), 'legacy'), { own: null, value: lab_record })
})
