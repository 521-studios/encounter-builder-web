import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildItemRef, materialPriceCp } from './itemRef.js'

test('an empty stack yields a pristine ref', () => {
  assert.deepEqual(buildItemRef({ game_id: 'weapons:1' }, []), { game_id: 'weapons:1' })
  assert.deepEqual(buildItemRef({ game_id: 'weapons:1' }, null), { game_id: 'weapons:1' })
})

test('a non-empty stack yields a derived ref with base, modifications (grade carried), and the last resolved json', () => {
  const stack = [
    { effect: { game_id: 'equipment:pot', name: 'Weapon Potency' }, grade: 2, item: { name: 'Rapier', v: 1 } },
    { effect: { game_id: 'equipment:strk', name: 'Striking' }, grade: null, item: { name: 'Rapier', v: 2 } },
  ]
  assert.deepEqual(buildItemRef({ game_id: 'weapons:1' }, stack), {
    base: { game_id: 'weapons:1' },
    modifications: [
      { effect_game_id: 'equipment:pot', effect_name: 'Weapon Potency', grade: 2, price_cp: null, price_mode: 'add' },
      { effect_game_id: 'equipment:strk', effect_name: 'Striking', grade: null, price_cp: null, price_mode: 'add' },
    ],
    json: { name: 'Rapier', v: 2 }, // the LAST resolved item is the snapshot
  })
})

test("a 'set' component (a scroll/wand spell) IS the whole price — base + others ignored", () => {
  // A Scroll of Fireball: generic Magic Scroll base (no standalone price) + a rank-3
  // spell whose rank variant is 30 gp. The composed total is that rank price, not
  // base(null)+spell — which would leave it unpriced.
  const stack = [{ effect: { game_id: 's:fireball', name: 'Fireball' }, grade: null, price_cp: 3000, price_mode: 'set', item: {} }]
  const ref = buildItemRef({ game_id: 'equipment:scroll' }, stack, '', null) // base has no price
  assert.equal(ref.price_cp, 3000)
  assert.equal(ref.modifications[0].price_mode, 'set')
})

test("a 'set' component with no resolved price leaves the line unpriced (no matching rank variant)", () => {
  const stack = [{ effect: { game_id: 's:x', name: 'Spell' }, grade: null, price_cp: null, price_mode: 'set', item: {} }]
  assert.equal(buildItemRef({ game_id: 'equipment:staff' }, stack, '', 5000).price_cp, undefined) // base priced, but the 'set' part isn't
})

test('modifications default to add mode; a mix of add components stays additive', () => {
  const stack = [{ effect: { game_id: 'e:x', name: 'X' }, grade: null, price_cp: 200, item: {} }] // no price_mode key
  const ref = buildItemRef({ game_id: 'w:1' }, stack, '', 100)
  assert.equal(ref.modifications[0].price_mode, 'add')
  assert.equal(ref.price_cp, 300)
})

test('buildItemRef sums base + component prices into ref.price_cp when all parts are priced', () => {
  const stack = [
    { effect: { game_id: 'e:pot', name: 'Weapon Potency' }, grade: 2, price_cp: 3500, item: {} }, // 35 gp
    { effect: { game_id: 'e:strk', name: 'Striking' }, grade: 4, price_cp: 6500, item: {} }, // 65 gp
  ]
  const ref = buildItemRef({ game_id: 'weapons:1' }, stack, '', 100) // base 1 gp = 100 cp
  assert.equal(ref.price_cp, 100 + 3500 + 6500) // 10100 cp = 101 gp
  assert.equal(ref.modifications[0].price_cp, 3500)
  assert.equal(ref.modifications[1].price_cp, 6500)
})

test('buildItemRef omits ref.price_cp when a component (or the base) has no price', () => {
  const priced = { effect: { game_id: 'e:pot', name: 'P' }, grade: 2, price_cp: 3500, item: {} }
  const unpriced = { effect: { game_id: 'e:prop', name: 'Prop' }, grade: null, price_cp: null, item: {} }
  // A single unpriced component leaves the whole line unpriced (no undercount).
  assert.equal(buildItemRef({ game_id: 'w:1' }, [priced, unpriced], '', 100).price_cp, undefined)
  // A missing base price does the same, even if every component is priced.
  assert.equal(buildItemRef({ game_id: 'w:1' }, [priced], '', null).price_cp, undefined)
})

test('a custom name overlays onto the resolved json without mutating it; blank name is ignored', () => {
  const last = { name: 'Rapier', stat_block: {} }
  const stack = [{ effect: { game_id: 'equipment:pot', name: 'Weapon Potency' }, grade: 2, item: last }]

  const named = buildItemRef({ game_id: 'weapons:1' }, stack, '  Sting  ')
  assert.equal(named.json.name, 'Sting') // trimmed + overlaid
  assert.equal(last.name, 'Rapier') // original untouched

  const blank = buildItemRef({ game_id: 'weapons:1' }, stack, '   ')
  assert.equal(blank.json.name, 'Rapier') // blank falls back to the resolved name
})

test('a grade of 0 or undefined normalizes to null in modifications', () => {
  const stack = [{ effect: { game_id: 'e:x', name: 'X' }, item: {} }] // no grade key
  assert.equal(buildItemRef({ game_id: 'w:1' }, stack).modifications[0].grade, null)
})

// pfsrd2's material price ruling, as relayed (76bn). gp → cp ×100.
const COLD_LOW = { grade: 'low', price_cp: 4000, cp_per_bulk: 400, per_bulk_text: '+4 gp per Bulk' }
const weapon = (bulk) => ({ type: 'weapon', stat_block: { item_category: 'Weapons', bulk } })
const armor = (bulk) => ({ type: 'armor', stat_block: { item_category: 'Armor', bulk } })

test('materialPriceCp: weapons count Bulk from the first (L and – count as 1)', () => {
  assert.equal(materialPriceCp(COLD_LOW, weapon({ value: 1, text: '1' })), 4400) // 44 gp
  assert.equal(materialPriceCp(COLD_LOW, weapon({ value: null, text: 'L' })), 4400) // L counts as 1
  assert.equal(materialPriceCp(COLD_LOW, weapon({ value: null, text: '–' })), 4400) // negligible too
  assert.equal(materialPriceCp(COLD_LOW, weapon({ value: 2, text: '2' })), 4800) // 48 gp
  // Standard cold iron at 1 Bulk: 880 + 88 = 968 gp.
  assert.equal(materialPriceCp({ price_cp: 88000, cp_per_bulk: 8800 }, weapon({ value: 1 })), 96800)
})

test('materialPriceCp: armor uses carried Bulk (worn + 1; L armor = 1)', () => {
  const low = { price_cp: 14000, cp_per_bulk: 1400 }
  assert.equal(materialPriceCp(low, armor({ value: 2, text: '2' })), 18200) // 140 + 14×3 = 182 gp
  assert.equal(materialPriceCp(low, armor({ value: null, text: 'L' })), 15400) // L armor = 1
})

test('materialPriceCp: ammunition takes a tenth of the listed price, shields and flat grades the bare one', () => {
  const ammo = { type: 'weapon', stat_block: { bulk: { text: 'L' }, statistics: { category: 'Ammunition' } } }
  assert.equal(materialPriceCp(COLD_LOW, ammo), 400) // 40 gp per 10, no Bulk add
  assert.equal(materialPriceCp({ price_cp: 40000, form: 'buckler' }, { type: 'shield', stat_block: { bulk: { value: 1 } } }), 40000)
  assert.equal(materialPriceCp({ price_cp: 50000 }, armor({ value: 1 })), 50000) // no per-Bulk add (Elven Chain)
})

test('materialPriceCp: anything it cannot price honestly is null (line stays unpriced)', () => {
  assert.equal(materialPriceCp(null, weapon({ value: 1 })), null)
  assert.equal(materialPriceCp({ cp_per_bulk: 400 }, weapon({ value: 1 })), null) // no listed price
  assert.equal(materialPriceCp({ price_cp: 4000, per_bulk_text: '+4 gp per Bulk' }, weapon({ value: 1 })), null) // unparsed add
  assert.equal(materialPriceCp(COLD_LOW, weapon(undefined)), null) // no Bulk
  assert.equal(materialPriceCp(COLD_LOW, weapon({ text: 'varies' })), null) // unreadable Bulk
})

test('a composed price is rounded to whole copper once, at the end (755a)', () => {
  const part = (price_cp, price_mode) => ({ effect: { game_id: 'm', name: 'M' }, price_cp, price_mode, item: { name: 'Sling Bullets' } })
  // 0.4 + 0.4 + 0.4 = 1.2: rounding each part first would lose it all.
  assert.equal(buildItemRef({ game_id: 'w' }, [part(0.4, 'add'), part(0.4, 'add')], '', 0.4).price_cp, 1)
  assert.equal(buildItemRef({ game_id: 'w' }, [part(10.6, 'set')], '', 1).price_cp, 11)
})

test("a 'replace-base' material replaces the base price and runes still add on top", () => {
  const stack = [
    { effect: { game_id: 'm:cold', name: 'Cold Iron Weapon' }, grade: 'low', price_cp: 4400, price_mode: 'replace-base', item: { name: 'Longsword' } },
    { effect: { game_id: 'r:pot', name: 'Weapon Potency' }, grade: 2, price_cp: 3500, price_mode: 'add', item: { name: 'Longsword' } },
  ]
  assert.equal(buildItemRef({ game_id: 'w:ls' }, stack, '', 100).price_cp, 7900) // 44 gp + 35 gp, not 1 gp + …
  assert.equal(buildItemRef({ game_id: 'w:ls' }, stack, '', null).price_cp, 7900) // the replaced base needn't be priced
  stack[0].price_cp = null
  assert.equal(buildItemRef({ game_id: 'w:ls' }, stack, '', 100).price_cp, undefined) // unpriceable material → unpriced line
})

test('materialPriceCp: armor by item_category alone, and a text-only numeric Bulk', () => {
  assert.equal(materialPriceCp({ price_cp: 14000, cp_per_bulk: 1400 }, { stat_block: { item_category: 'Armor', bulk: { value: 2 } } }), 18200)
  assert.equal(materialPriceCp(COLD_LOW, weapon({ text: '2' })), 4800)
  assert.equal(materialPriceCp(COLD_LOW, weapon({ text: '' })), 4400) // blank = light end → 1
})

test("replace-base combinations: alone, under 'set', with an unpriced rune, two materials", () => {
  const mat = (cp) => ({ effect: { game_id: 'm', name: 'M' }, price_cp: cp, price_mode: 'replace-base', item: {} })
  const rune = (cp) => ({ effect: { game_id: 'r', name: 'R' }, price_cp: cp, price_mode: 'add', item: {} })
  const ref = buildItemRef({ game_id: 'w' }, [mat(4400)], '', 100)
  assert.equal(ref.price_cp, 4400)
  assert.equal(ref.modifications[0].price_mode, 'replace-base') // round-trips in the ref
  const set = { effect: { game_id: 's', name: 'S' }, price_cp: 3000, price_mode: 'set', item: {} }
  assert.equal(buildItemRef({ game_id: 'w' }, [mat(4400), set], '', 100).price_cp, 3000) // 'set' still wins
  assert.equal(buildItemRef({ game_id: 'w' }, [mat(4400), rune(null)], '', 100).price_cp, undefined) // unpriced rune → unpriced
  assert.equal(buildItemRef({ game_id: 'w' }, [mat(4400), mat(9680)], '', 100).price_cp, undefined) // two materials → unpriced, not summed
})

test('a rune that replaced another is priced once, from the runes still on the item (wp1s2)', () => {
  const gp = (value) => ({ price: { currency: 'gp', value } })
  const on = (...runes) => ({ name: 'Longsword', stat_block: { runes } })
  const rune = (grade, price_cp, item) => ({ effect: { game_id: 'r:strk', name: 'Striking' }, grade, price_cp, price_mode: 'add', item })
  const cost = (stack) => buildItemRef({ game_id: 'w:ls' }, stack, '', 100).price_cp
  const first = rune(4, 6500, on(gp(65)))
  assert.equal(cost([first]), 6600)
  assert.equal(cost([first, rune(12, 106500, on(gp(1065)))]), 106600) // 1,066 gp, not 1,131
  assert.equal(cost([rune(12, 106500, on(gp(1065))), rune(4, 6500, on(gp(65)))]), 6600) // lowered again
  assert.equal(cost([first, rune(2, 3500, on(gp(65), gp(35)))]), 10100) // two different runes: both

  // A material's price comes from its own part, added or in place of the base's.
  const material = (price_mode) => ({ effect: { game_id: 'm:cold', name: 'Cold Iron Weapon' }, grade: 'low', price_cp: 4400, price_mode, item: on(gp(65)) })
  assert.equal(cost([first, material('add')]), 11000)
  assert.equal(cost([first, material('replace-base')]), 10900)
  assert.equal(cost([rune(4, 6500, on({ name: 'Homemade' }))]), undefined) // a rune without a price
})
