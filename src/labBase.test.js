import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homebrewRecord, labGap, opensInLab } from './labBase.js'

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
