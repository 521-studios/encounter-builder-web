import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cascadeGear, itemKeys, remapGroups } from './gearCascade.js'
import { tag } from '@521studios/monster-lab/engine'

// Trimmed from pfsrd2-data, as 521-engine's own equip tests are: the Bestiary Boggard
// Warrior prints legacy links (club 2, javelin 71, studded leather 5).
const link = (name, aonid, obj) => ({ links: [{ alt: name, aonid, 'game-obj': obj, name, type: 'link' }], name, subtype: 'item', type: 'stat_block_section' })
const strike = (kind, weapon, bonuses, formula, type, traits) => ({
  attack: { action_type: { name: 'One Action' }, attack_type: kind, bonus: { bonuses }, damage: [{ damage_type: type, formula }], name: kind === 'melee' ? 'Melee' : 'Ranged', traits, weapon },
  name: kind === 'melee' ? 'Melee' : 'Ranged',
})
const warrior = (gear = [link('club', 2, 'Weapons'), link('javelin', 71, 'Weapons'), link('studded leather armor', 5, 'Armor')]) => ({
  name: 'Boggard Warrior',
  edition: 'legacy',
  stat_block: {
    creature_type: { level: 2 },
    statistics: { str: 4, dex: 0, con: 3 },
    defense: { ac: { value: 17 } },
    gear,
    offense: {
      offensive_actions: [
        strike('melee', 'club', [10, 5, 0], '1d6+6', 'bludgeoning'),
        strike('ranged', 'javelin', [10, 5, 0], '1d6+4', 'piercing', [{ name: 'Thrown' }, { name: 'Range', value: 'increment 30 feet' }]),
      ],
    },
  },
})
const weapon = (name, aonid, kind, formula, type, extra = {}) => ({
  name, aonid, 'game-obj': 'Weapons', ...extra,
  stat_block: { traits: [], offense: { weapon_modes: [{ subtype: kind, damage: [{ formula, damage_type: type }] }] } },
})
const LONGSWORD = weapon('Longsword', 31, 'melee', '1d8', 'slashing')
// The remastered club links back to the legacy one the Bestiary prints.
const CLUB_REMASTERED = weapon('Club', 357, 'melee', '1d6', 'bludgeoning', { alternate_link: { aonid: 2, 'game-obj': 'Weapons', alternate_type: 'legacy' } })
const JAVELIN = weapon('Javelin', 71, 'ranged', '1d6', 'piercing')
const STUDDED = { name: 'Studded Leather Armor', aonid: 5, 'game-obj': 'Armor', stat_block: { defense: { ac_bonus: { bonus_value: 2 }, dex_cap: { bonus_cap: 3 } } } }
const CHAIN = { name: 'Chain Mail', aonid: 8, 'game-obj': 'Armor', stat_block: { defense: { ac_bonus: { bonus_value: 4 }, dex_cap: { bonus_cap: 1 } } } }
const POTION = { name: 'Minor Healing Potion', aonid: 186, 'game-obj': 'Equipment', stat_block: {} }

const docs = { longsword: LONGSWORD, club: CLUB_REMASTERED, javelin: JAVELIN, studded: STUDDED, chain: CHAIN, potion: POTION }
const byAonid = { 'Armor:5': 'studded', 'Weapons:2': 'club-legacy' }
function api(extra = {}) {
  const calls = []
  return {
    calls,
    entryFull: async (id) => {
      calls.push(id)
      if (id === 'club-legacy') return weapon('Club', 2, 'melee', '1d6', 'bludgeoning')
      if (!docs[id]) throw Object.assign(new Error('not found'), { status: 404 })
      return docs[id]
    },
    entryByAonid: async (obj, aonid) => {
      const id = byAonid[`${obj}:${aonid}`]
      if (!id) throw Object.assign(new Error('not found'), { status: 404 })
      return { entry: { game_id: id, edition: 'legacy' } }
    },
    ...extra,
  }
}
const li = (game_id) => ({ ref: { game_id }, qty: 1 })
const weapons = (c) => c.stat_block.offense.offensive_actions.map((s) => s.attack.weapon)

test('an untouched creature (empty loadout, not seeded) shows as printed', async () => {
  assert.equal(await cascadeGear(warrior(), [], false, api()), null)
})

test('before seeding only equips run: a loadout longsword adds a Strike, the printed gear stays', async () => {
  const g = await cascadeGear(warrior(), [li('longsword')], false, api())
  assert.deepEqual(weapons(g.creature), ['club', 'longsword', 'javelin'])
  assert.deepEqual(g.creature.stat_block.gear.map((x) => x.name), ['club', 'javelin', 'studded leather armor', 'longsword'])
  assert.equal(g.patches.applied_patches[0].change_category, 'gear')
  // Only what's new is marked: the javelin Strike moved down but didn't change.
  assert.deepEqual(g.patches.applied_patches[0].operations.map((o) => `${o.op} ${o.path}`), ['add /stat_block/gear/3', 'add /stat_block/offense/offensive_actions/1'])
  assert.deepEqual(g.notes, [])
  assert.equal(JSON.stringify(g.creature).includes('lab_id'), false, 'the shown block carries no engine tags')
})

test('a remastered club pairs with the printed legacy club (alternate link): no change', async () => {
  assert.deepEqual(itemKeys(CLUB_REMASTERED), ['Weapons:357', 'Weapons:2'])
  assert.equal(await cascadeGear(warrior(), [li('club'), li('javelin'), li('studded')], true, api()), null)
})

test('once seeded, printed gear the loadout lacks comes off: the armor, and the club for a longsword', async () => {
  const g = await cascadeGear(warrior(), [li('longsword'), li('javelin')], true, api())
  assert.deepEqual(weapons(g.creature), ['longsword', 'javelin'], 'equips first, so the longsword is based on the club')
  assert.equal(g.creature.stat_block.offense.offensive_actions[0].attack.damage[0].formula, '1d8+6')
  assert.ok(g.creature.stat_block.defense.ac.value < 17, 'studded leather off lowers AC')
  assert.equal(g.patches.applied_patches[0].operations.some((o) => o.op === 'remove'), false, 'a removed item marks nothing')
  assert.deepEqual(g.notes, [])
})

test('armor swaps for armor: the printed one comes off first; a second suit is noted, not stacked', async () => {
  const swap = await cascadeGear(warrior(), [li('club'), li('javelin'), li('chain')], true, api())
  assert.deepEqual(swap.notes, [])
  assert.equal(swap.creature.stat_block.defense.ac.value, 19, 'studded leather +2 off, chain mail +4 on')
  assert.deepEqual(swap.creature.stat_block.gear.map((x) => x.name), ['club', 'javelin', 'chain mail'])
  const second = await cascadeGear(warrior(), [li('chain')], false, api())
  assert.deepEqual(second.notes, ['Couldn’t add Chain Mail: the creature already has studded leather armor'])
  assert.equal(second.creature.stat_block.defense.ac.value, 17)
})

test("not stat-block gear (a potion) is skipped silently; a printed entry with no link is noted when seeded", async () => {
  assert.equal(await cascadeGear(warrior(), [li('potion')], false, api()), null)
  const gear = [link('club', 2, 'Weapons'), { name: 'tattered cloak', subtype: 'item', type: 'stat_block_section' }]
  const g = await cascadeGear(warrior(gear), [li('club'), li('potion')], true, api())
  assert.deepEqual(g.notes, ['tattered cloak: not in the rules data, shown as printed'])
  assert.deepEqual(g.creature.stat_block.gear.map((x) => x.name), ['club', 'tattered cloak'])
})

test('a printed item the data API cannot resolve is noted and left as printed', async () => {
  const gear = [link('club', 2, 'Weapons'), link('spiked gauntlet', 999, 'Weapons')]
  const g = await cascadeGear(warrior(gear), [li('club')], true, api())
  assert.deepEqual(g.notes, ['spiked gauntlet: not in the rules data, shown as printed'])
})

test("a weapon the engine can't equip is noted, not dropped", async () => {
  docs.broken = { name: 'Broken Bow', aonid: 1, 'game-obj': 'Weapons', stat_block: {} }
  const g = await cascadeGear(warrior(), [li('broken')], false, api())
  assert.equal(g.notes.length, 1)
  assert.match(g.notes[0], /^Couldn’t add Broken Bow: /)
})

test("a loadout item that doesn't load is skipped (its card shows the error)", async () => {
  assert.equal(await cascadeGear(warrior(), [li('nope')], false, api()), null)
})

test('once seeded, a loadout row that fails to load holds the printed gear (it could be any of it)', async () => {
  const g = await cascadeGear(warrior(), [li('nope'), li('javelin')], true, api())
  assert.deepEqual(g.notes, ['Some equipment didn’t load, so the printed gear is shown as printed'])
  assert.deepEqual(weapons(g.creature), ['club', 'javelin'])
  assert.equal(g.creature.stat_block.defense.ac.value, 17)
})

test("a template's highlights follow their items past an inserted Strike; appends land on the right item", async () => {
  const g = await cascadeGear(warrior(), [li('longsword')], false, api())
  // A template that changed the javelin Strike (index 1 before the gear) and appended a gear entry.
  const groups = [{ template_name: 'Elite', operations: [{ op: 'replace', path: '/stat_block/offense/offensive_actions/1/attack/bonus' }, { op: 'add', path: '/stat_block/gear/-' }] }]
  const out = g.remap(groups)[0].operations.map((o) => o.path)
  assert.deepEqual(out, ['/stat_block/offense/offensive_actions/2/attack/bonus', '/stat_block/gear/2'])
  // An item the gear took off drops its op.
  const before = tag(warrior(), 'base')
  const after = structuredClone(before)
  after.stat_block.offense.offensive_actions.shift()
  assert.deepEqual(remapGroups([{ operations: [{ op: 'replace', path: '/stat_block/offense/offensive_actions/0/attack/bonus' }] }], before, after)[0].operations, [])
})
