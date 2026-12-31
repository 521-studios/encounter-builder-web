import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cascadeGear, itemKeys, loadoutIndex, remapGroups } from './gearCascade.js'
import { apply, tag, untagItems } from '@521studios/monster-lab/engine'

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

test('new armor replaces the printed suit, and says so; a second suit in the loadout is noted', async () => {
  const swap = await cascadeGear(warrior(), [li('chain')], false, api())
  assert.deepEqual(swap.notes, ['Chain Mail replaces studded leather armor'])
  assert.equal(swap.creature.stat_block.defense.ac.value, 19, 'studded leather +2 off, chain mail +4 on')
  assert.deepEqual(swap.creature.stat_block.gear.map((x) => x.name), ['club', 'javelin', 'chain mail'])
  assert.equal(await cascadeGear(warrior(), [], false, api()), null, 'taken out of the loadout: as printed again')

  const chainFirst = await cascadeGear(warrior(), [li('chain'), li('studded')], false, api())
  assert.deepEqual(chainFirst.notes, ['Chain Mail replaces studded leather armor', 'Couldn’t add Studded Leather Armor: the creature already has chain mail'])
  assert.equal(chainFirst.creature.stat_block.defense.ac.value, 19)
  const studdedFirst = await cascadeGear(warrior(), [li('studded'), li('chain')], false, api())
  assert.deepEqual(studdedFirst.notes, ['Couldn’t add Chain Mail: the creature already has studded leather armor'])
  assert.equal(studdedFirst.creature.stat_block.defense.ac.value, 17)
})

test('a swap takes off both of two printed suits, never a religious symbol (linked as Armor in the data)', async () => {
  const gear = [link('religious symbol', 22, 'Armor'), link("explorer's clothing", 2, 'Armor'), link('studded leather armor', 5, 'Armor')]
  docs.symbol = { ...STUDDED, name: 'Gi', aonid: 22 }
  docs.clothing = { name: "Explorer's Clothing", aonid: 2, 'game-obj': 'Armor', stat_block: { defense: { ac_bonus: { bonus_value: 0 }, dex_cap: { bonus_cap: 5 } } } }
  Object.assign(byAonid, { 'Armor:22': 'symbol', 'Armor:2': 'clothing' })
  const g = await cascadeGear(warrior(gear), [li('chain')], false, api())
  assert.deepEqual(g.notes, ["Chain Mail replaces explorer's clothing and studded leather armor"])
  assert.deepEqual(g.creature.stat_block.gear.map((x) => x.name), ['religious symbol', 'chain mail'])
  assert.equal(g.creature.stat_block.defense.ac.value, 19)
  // Seeded without it, the symbol comes off after the new armor is on.
  const off = await cascadeGear(warrior([gear[0]]), [li('chain')], true, api())
  assert.deepEqual([off.notes, off.creature.stat_block.gear.map((x) => x.name)], [[], ['chain mail']])
  assert.equal(off.creature.stat_block.defense.ac.value, 21)
  // One of the two can't be taken off: neither is, and the note says what is in the way.
  delete byAonid['Armor:5']
  const held = await cascadeGear(warrior(gear), [li('chain')], false, api())
  byAonid['Armor:5'] = 'studded'
  assert.deepEqual(held.notes, ['Couldn’t add Chain Mail: the creature also wears studded leather armor, which isn’t in the rules data or didn’t load'], 'the one that is stuck')
  assert.deepEqual(held.creature.stat_block.gear.map((x) => x.name), gear.map((x) => x.name))
  assert.equal(held.creature.stat_block.defense.ac.value, 17)
})

test('a shield replaces the printed shield, and leaves the armor and the creature’s own Shield Block', async () => {
  const shield = (name, aonid, bonus) => ({ name, aonid, 'game-obj': 'Shields', stat_block: { subtype: 'shield', defense: { ac_bonus: { bonus_type: 'shield', bonus_value: bonus }, hitpoints: {} } } })
  docs.buckler = shield('Buckler', 1, 1)
  docs.steel = shield('Steel Shield', 3, 2)
  byAonid['Shields:1'] = 'buckler'
  const guard = warrior([link('buckler', 1, 'Shields'), link('studded leather armor', 5, 'Armor')])
  guard.stat_block.defense.reactive_abilities = [{ name: 'Shield Block', effect: 'The guard also pushes the attacker 5 feet.' }]
  const seeded = await cascadeGear(guard, [li('steel'), li('studded')], true, api())
  const g = await cascadeGear(guard, [li('steel')], false, api())
  for (const x of [g, seeded]) assert.deepEqual(x.creature.stat_block.defense.reactive_abilities.map((a) => a.effect), ['The guard also pushes the attacker 5 feet.'])
  assert.deepEqual(g.notes, ['Steel Shield replaces buckler'])
  assert.deepEqual(g.creature.stat_block.gear.map((x) => x.name), ['steel shield', 'studded leather armor'], 'in its place')
  assert.deepEqual(g.creature.stat_block.defense.ac.modifiers.map((m) => m.name), ['19 with shield raised'])
})

test('2303: the Strike of a weapon attached to a shield goes with it, swapped or taken off', async () => {
  const shield = (name, aonid) => ({ name, aonid, 'game-obj': 'Shields', stat_block: { subtype: 'shield', defense: { ac_bonus: { bonus_type: 'shield', bonus_value: 1 }, hitpoints: {} } } })
  docs.steel = shield('Steel Shield', 3)
  docs.buckler = shield('Buckler', 1)
  byAonid['Shields:3'] = 'steel'
  const both = link('steel shield', 3, 'Shields')
  const printed = { ...both, name: 'steel shield with shield boss', links: [...both.links, ...link('shield boss', 41, 'Weapons').links] }
  const doorwarden = warrior([link('club', 2, 'Weapons'), printed])
  doorwarden.stat_block.offense.offensive_actions.push(strike('melee', 'shield boss', [10, 5, 0], '1d6+4', 'bludgeoning'))
  const swap = await cascadeGear(doorwarden, [li('buckler')], false, api())
  assert.deepEqual(swap.notes, ['Buckler replaces steel shield with shield boss'])
  assert.deepEqual(weapons(swap.creature), ['club', 'javelin'])
  const bare = await cascadeGear(doorwarden, [li('club')], true, api())
  assert.deepEqual(bare.notes, [])
  assert.deepEqual(weapons(bare.creature), ['club', 'javelin'])
  assert.equal(await cascadeGear(doorwarden, [], false, api()), null, 'nothing came off')
  // Clockwork Rifler: both weapons' Strikes go.
  docs.musket = weapon('Musket', 198, 'ranged', '1d6', 'piercing')
  byAonid['Weapons:198'] = 'musket'
  const gun = { ...link('musket', 198, 'Weapons'), name: 'musket with bayonet', links: [...link('musket', 198, 'Weapons').links, ...link('bayonet', 186, 'Weapons').links] }
  const rifler = warrior([gun])
  rifler.stat_block.offense.offensive_actions = [strike('melee', 'bayonet', [10, 5, 0], '1d4+4', 'piercing'), strike('ranged', 'musket', [10, 5, 0], '1d6', 'piercing')]
  const off = await cascadeGear(rifler, [], true, api())
  assert.deepEqual(off.notes, [])
  assert.deepEqual(weapons(off.creature), [])
  const noStrike = warrior([link('club', 2, 'Weapons'), printed])
  assert.deepEqual((await cascadeGear(noStrike, [li('club')], true, api())).notes, [])
})

test('once seeded, two printed suits both in the loadout stay as printed; new armor replaces a printed suit', async () => {
  docs.leather = { ...STUDDED, name: 'Leather Armor', aonid: 4 }
  const two = warrior([link('leather armor', 4, 'Armor'), link('studded leather armor', 5, 'Armor')])
  assert.equal(await cascadeGear(two, [li('studded'), li('leather')], true, api()), null)
  const swap = await cascadeGear(warrior(), [li('club'), li('javelin'), li('chain')], true, api())
  assert.deepEqual(swap.notes, ['Chain Mail replaces studded leather armor'])
  assert.equal(swap.creature.stat_block.defense.ac.value, 19, 'studded leather +2 off, chain mail +4 on')
  assert.deepEqual(swap.creature.stat_block.gear.map((x) => x.name), ['club', 'javelin', 'chain mail'])
})

// 88jq: as Commander Arsiella Dei prints. The AC of 17 counts the chain mail (+4), not the studded leather (+2).
test('a creature printed with two suits: taking off or swapping either keeps the AC right', async () => {
  byAonid['Armor:8'] = 'chain'
  docs.leather = { ...STUDDED, name: 'Leather Armor', aonid: 4 }
  const two = warrior([link('chain mail', 8, 'Armor'), link('studded leather armor', 5, 'Armor')])
  const run = async (loadout, a = api()) => {
    const g = await cascadeGear(two, loadout.map(li), true, a)
    return [g.creature.stat_block.defense.ac.value, g.creature.stat_block.gear.map((x) => x.name), g.notes]
  }
  assert.deepEqual(await run(['chain']), [17, ['chain mail'], []])
  assert.deepEqual(await run(['studded']), [15, ['studded leather armor'], []])
  assert.deepEqual(await run([]), [13, [], []])
  assert.deepEqual(await run(['leather']), [15, ['leather armor'], ['Leather Armor replaces chain mail and studded leather armor']])
  // The editor replays the same steps, so they carry the other suit too.
  const { steps, creature } = await cascadeGear(two, [li('studded')], true, api())
  assert.deepEqual(Object.values(steps[0].params.worn).map((d) => d.name), ['Studded Leather Armor'])
  assert.equal(creature.stat_block.gear.length, 1)
  // One suit's catalog entry is missing: the other can't come off, and the note says why.
  const missing = api({ entryByAonid: async (obj, aonid) => (aonid === 5 ? Promise.reject(Object.assign(new Error('not found'), { status: 404 })) : api().entryByAonid(obj, aonid)) })
  assert.deepEqual((await run([], missing))[2], [
    'studded leather armor: not in the rules data, shown as printed',
    'Couldn’t take off chain mail: the creature also wears studded leather armor, which isn’t in the rules data or didn’t load',
  ])
})

test("not stat-block gear (a potion) is skipped silently; a printed entry with no link is noted when seeded", async () => {
  assert.equal(await cascadeGear(warrior(), [li('potion')], false, api()), null)
  const gear = [link('club', 2, 'Weapons'), { name: 'tattered cloak', subtype: 'item', type: 'stat_block_section' }]
  const g = await cascadeGear(warrior(gear), [li('club'), li('potion')], true, api())
  assert.deepEqual(g.notes, ['tattered cloak: not in the rules data, shown as printed'])
  assert.deepEqual(g.creature.stat_block.gear.map((x) => x.name), ['club', 'tattered cloak'])
})

test('a printed item is fetched by its entry id', async () => {
  const both = api({ entryByAonid: async () => ({ entry: { entry_id: 'club', game_id: 'shared', edition: 'legacy' } }) })
  await cascadeGear(warrior([link('club', 2, 'Weapons')]), [li('club')], true, both)
  assert.deepEqual([...new Set(both.calls)], ['club'])
})

test("nxpz: a printed item whose lookup fails didn't load; one with no entry isn't in the rules data", async (t) => {
  t.mock.method(console, 'warn', () => {})
  const gear = [link('club', 2, 'Weapons'), link('spiked gauntlet', 999, 'Weapons')]
  const notes = async (extra) => (await cascadeGear(warrior(gear), [li('club')], true, api(extra))).notes
  const down = async () => {
    throw Object.assign(new Error('try again later'), { status: 503 })
  }
  assert.deepEqual(await notes({ entryByAonid: down }), ['spiked gauntlet: didn’t load, shown as printed'])
  assert.deepEqual(await notes({ entryByAonid: async () => ({ matches: [] }) }), ['spiked gauntlet: not in the rules data, shown as printed'])
  const found = async () => ({ entry: { game_id: 'gauntlet', edition: 'legacy' } })
  assert.deepEqual(await notes({ entryByAonid: found, entryFull: async (id) => (id === 'gauntlet' ? down() : docs[id]) }), ['spiked gauntlet: didn’t load, shown as printed'])
})

test('o3wu: before seeding, a printed suit that blocks the swap says why', async (t) => {
  t.mock.method(console, 'warn', () => {})
  const suit = (status) => ({ entryByAonid: async () => Promise.reject(Object.assign(new Error('no'), { status })) })
  const notes = async (loadout, extra) => (await cascadeGear(warrior(), loadout.map(li), false, api(extra))).notes
  const [down] = await notes(['chain'], suit(503))
  assert.match(down, /^Couldn’t add Chain Mail: .* already has studded leather armor, which didn’t load$/)
  const [gone] = await notes(['chain'], suit(404))
  assert.match(gone, /already has studded leather armor, which isn’t in the rules data$/)
  // A second suit in the loadout is blocked by the first, not by a load.
  assert.doesNotMatch((await notes(['chain', 'studded'])).join(), /didn’t load|rules data/)
  // Nor is one behind a suit that's worn as printed.
  assert.deepEqual(await notes(['studded', 'chain'], suit(503)), ['Couldn’t add Chain Mail: the creature already has studded leather armor'])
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

test("a loadout item that doesn't load is noted, and the rest still goes on", async () => {
  const g = await cascadeGear(warrior(), [li('nope'), li('longsword')], false, api())
  assert.deepEqual(g.notes, ['Some equipment didn’t load, so it wasn’t added to the stat block'])
  assert.deepEqual(weapons(g.creature), ['club', 'longsword', 'javelin'])
})

test('once seeded, a loadout row that fails to load holds the printed gear (it could be any of it)', async () => {
  const g = await cascadeGear(warrior(), [li('nope'), li('javelin')], true, api())
  assert.deepEqual(g.notes, ['Some equipment didn’t load, so the printed gear is shown as printed'])
  assert.deepEqual(weapons(g.creature), ['club', 'javelin'])
  assert.equal(g.creature.stat_block.defense.ac.value, 17)
  const chain = await cascadeGear(warrior(), [li('nope'), li('chain')], true, api())
  assert.match(chain.notes[1], /^Couldn’t add Chain Mail/, 'no swap either')
  assert.equal(chain.creature.stat_block.defense.ac.value, 17)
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

// 94yz: Monster Lab's editor draws the gear itself, from the steps.
test('steps replay to the same creature, without the ones a swap tried and took back', async () => {
  const w = warrior()
  const out = await cascadeGear(w, [{ ref: { game_id: 'chain' } }, { ref: { game_id: 'longsword' } }], false, api())
  assert.deepEqual(out.steps.map((s) => [s.kind, s.params.item.name, Boolean(s.params.replaces)]), [['equip', 'Chain Mail', true], ['equip', 'Longsword', false]])
  let doc = tag(w, 'base')
  out.steps.forEach((s, i) => {
    const r = apply(doc, { ...s, id: `gear${i}`, on: true, v: 1 })
    assert.equal(r.status, 'applied', r.reason)
    doc = r.creature
  })
  assert.deepEqual(untagItems(doc), out.creature)
})

test('an item that can’t go on leaves no step', async () => {
  const out = await cascadeGear(warrior(), [{ ref: { game_id: 'chain' } }, { ref: { game_id: 'studded' } }], false, api())
  assert.equal(out.notes.length, 2)
  assert.deepEqual(out.steps.map((s) => s.params.item.name), ['Chain Mail'])
})

test('loadoutIndex finds the row a gear line or a Strike comes from', () => {
  const items = [null, POTION, CLUB_REMASTERED, LONGSWORD]
  assert.equal(loadoutIndex(link('club', 2, 'Weapons'), items), 2, 'by either edition’s link')
  assert.equal(loadoutIndex(strike('melee', '+1 longsword', [1], '1d8', 'slashing'), items), 3, 'a Strike by its weapon')
  assert.equal(loadoutIndex(link('studded leather armor', 5, 'Armor'), items), -1, 'printed, not in the list')
})
