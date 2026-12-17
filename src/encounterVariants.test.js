import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeVariant, activeEncounter, removeVariant, toEncounterInput, newVariant } from './model.js'

// gql1.4: mirrors the API's model.Active (variants_test.go).
const mon = (id, only_in) => ({ id, type: 'monster', monster: { ref: { game_id: id }, count: 1, adjustment: 'none' }, ...(only_in ? { only_in } : {}) })
const gear = (id, from) => ({ id, type: 'treasure', treasure: { ref: { game_id: 'g' }, qty: 1, from_creature: from } })
const enc = {
  variants: [{ id: 'lo', name: '1-2', kind: 'subtier', default: true }, { id: 'hi', name: '3-4', kind: 'subtier' }],
  content: [mon('a', ['lo']), mon('b', ['hi']), mon('c'), gear('ga', 'a:1'), gear('gb', 'b:1'), gear('gx', 'zz:1')],
  kills: { 'a:1': { killed: true }, 'b:1': { killed: true } },
}
const ids = (e) => activeEncounter(e).content.map((c) => c.id).join(' ')

test('the active variant filters rows; gear follows its creature; kills follow the rows', () => {
  assert.equal(activeVariant(enc), 'lo')
  assert.equal(ids(enc), 'a c ga gx')
  const hi = { ...enc, variant: 'hi' }
  assert.equal(ids(hi), 'b c gb gx')
  assert.deepEqual(Object.keys(activeEncounter(hi).kills), ['b:1'])
  assert.equal(ids({ ...enc, variant: 'gone' }), 'a c ga gx') // a deleted pick falls back
  assert.equal(activeEncounter({ content: [mon('a')] }).content.length, 1) // no variants: as-is
})

test('removing a variant untags rows, clears the pick and passes the default on', () => {
  const p = removeVariant({ ...enc, variant: 'lo' }, 'lo')
  assert.deepEqual(p.variants.map((v) => [v.id, !!v.default]), [['hi', true]])
  assert.equal(p.variant, '')
  assert.equal(p.content[0].only_in.length, 0)
})

test('the save carries variants, bundles, the pick, and only_in on non-gear rows', () => {
  const tagged = { ...enc, variant: 'hi', treasure_bundles: '2', content: [...enc.content, { ...gear('gy', 'a:1'), only_in: ['hi'] }] }
  const input = toEncounterInput(tagged)
  assert.deepEqual(input.variants[0], { id: 'lo', name: '1-2', kind: 'subtier', default: true })
  assert.equal(input.treasure_bundles, 2)
  assert.equal(input.variant, 'hi')
  assert.deepEqual(input.content.find((c) => c.id === 'a').only_in, ['lo'])
  assert.equal(input.content.find((c) => c.id === 'gy').only_in, undefined) // gear never carries a tag
  assert.equal(newVariant([]).default, true)
  assert.equal(newVariant([{}]).default, undefined)
})

test('the module rollup counts only the active variant', async () => {
  const { rollupEncounters } = await import('./budget.js')
  const coin = (id, gp, only_in) => ({ id, type: 'coin', coin: { gp }, only_in })
  const e = { id: 'e', name: 'E', variants: enc.variants, content: [coin('c1', 10, ['lo']), coin('c2', 1000, ['hi'])] }
  const cp = (x) => rollupEncounters([x], () => null, () => ({ level: 1, size: 4 })).rows[0].cp
  assert.equal(cp(e), 1000)
  assert.equal(cp({ ...e, variant: 'hi' }), 100000)
})
