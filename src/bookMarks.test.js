import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { bookMarks } from './bookMarks.js'

const hunter = () => JSON.parse(readFileSync(new URL('../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
const ops = (edit) => {
  const creature = hunter()
  edit(creature.stat_block)
  const { template, patches } = bookMarks(hunter(), creature, 'Elite')
  assert.equal(template.name, 'Elite')
  return patches.applied_patches[0].operations.map((o) => `${o.op} ${o.path}`)
}

test('bookMarks marks what changed or was added, where it is on the creature', () => {
  assert.deepEqual(ops(() => {}), [])
  assert.deepEqual(ops((sb) => { sb.defense.ac.value += 1 }), ['replace /stat_block/defense/ac/value'])
  assert.deepEqual(ops((sb) => { sb.statistics.skills.unshift({ ...sb.statistics.skills[0], name: 'Warfare Lore' }) }), ['add /stat_block/statistics/skills/0'])
})

test('bookMarks: something taken off leaves no mark, on itself or on what moves up', () => {
  assert.deepEqual(ops((sb) => { sb.statistics.skills.shift() }), [])
  assert.deepEqual(ops((sb) => { sb.offense.offensive_actions.shift() }), [], 'the next Melee is another weapon')
  const swap = (sb) => { const [club] = sb.offense.offensive_actions; club.attack.weapon = 'maul'; club.attack.damage[0].formula = '1d12+7' }
  assert.deepEqual(ops(swap), ['add /stat_block/offense/offensive_actions/0'], 'a swapped Strike is new as a whole, and the next one is as printed')
  // greatclub for greatclub: the engine puts the new one after the tongue
  assert.deepEqual(ops((sb) => { swap(sb); const L = sb.offense.offensive_actions; L[0].attack.weapon = 'greatclub'; L.splice(1, 0, L.shift()) }), ['add /stat_block/offense/offensive_actions/1'])
  const caster = (levels) => ({ stat_block: { offense: { offensive_actions: [{ name: 'Spells', spells: { spell_list: levels.map(([level_text, flag]) => ({ type: 'stat_block_section', subtype: 'spell_list', level_text, [flag]: true, spells: [{ name: level_text + flag }] })) } }] } } })
  const ranks = [['3rd'], ['2nd', 'cantrips'], ['2nd', 'constant'], ['2nd'], ['1st']]
  for (const off of [0, 1, 2]) assert.deepEqual(bookMarks(caster(ranks), caster(ranks.toSpliced(off, 1)), 'x').patches.applied_patches[0].operations, [])
})
