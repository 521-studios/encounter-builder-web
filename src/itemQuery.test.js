import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import { bookItemLine, parseItemName, resolveRunes, searchBookItems } from './itemQuery.js'
import { treasureLineInput } from './model.js'
import ItemComposeView from './components/ItemComposeView.jsx'

afterEach(() => cleanup())

const grades = (...gs) => gs.map(([level, price_cp]) => ({ level, price_cp }))
const ELIGIBLE = {
  runes: {
    fundamental: [
      { game_id: 'mythic', name: 'Mythic Striking', grades: grades([20, 7000000]) },
      { game_id: 'str', name: 'Striking', grades: grades([4, 6500], [12, 106500], [19, 3106500]) },
      { game_id: 'pot', name: 'Weapon Potency', grades: grades([2, 3500], [10, 93500], [16, 893500]) },
    ],
    property: [
      { game_id: 'gt', name: 'Ghost Touch', grades: grades([4, 7500]) },
      { game_id: 'fl', name: 'Flaming', grades: grades([8, 50000], [15, 650000]) },
      { game_id: 'gk', name: 'Giant-Killing', grades: grades([8, 45000]) },
    ],
  },
}
const PICK = {
  game_id: 'pick', name: 'Pick', type: 'weapons', level: 0, edition: 'remastered', price_cp: 70,
  alternate: { game_id: 'pick-l', name: 'Pick', type: 'weapons', level: 0, edition: 'legacy', price_cp: 70 },
}
const SCROLL = {
  game_id: 'scroll', name: 'Magic Scroll', type: 'equipment', level: 1, edition: 'remastered',
  alternate: { game_id: 'scroll-l', name: 'Scroll', type: 'equipment', level: 1, edition: 'legacy' },
}
const SCROLL_FULL = {
  name: 'Magic Scroll',
  stat_block: {
    variants: [
      { name: '1st-rank Scroll', spell_rank: 1, level: 1, price: { value: 4, currency: 'gp' } },
      { name: '2nd-rank Scroll', spell_rank: 2, level: 3, price: { value: 12, currency: 'gp' } },
    ],
  },
}
function fakeApi({ items = {}, spells = [], eligible = () => ELIGIBLE } = {}) {
  const calls = []
  return {
    calls,
    suggestItems: async (q, filters) => (calls.push([q, filters]), items[q.toLowerCase()] || []),
    suggestSpells: async () => spells,
    templatesGet: async (path) => eligible(path),
    entryFull: async () => SCROLL_FULL,
  }
}

test('parseItemName reads runes, scrolls and wands, and leaves other searches alone', () => {
  assert.deepEqual(parseItemName('+1 striking pick'), { runes: { potency: 1, fundamental: { name: 'striking', tier: 0 } }, rest: 'pick' })
  assert.deepEqual(parseItemName('+2 Greater Striking ghost touch whip'), { runes: { potency: 2, fundamental: { name: 'striking', tier: 1 } }, rest: 'ghost touch whip' })
  assert.deepEqual(parseItemName('rapier +1'), { runes: { potency: 1 }, rest: 'rapier' })
  assert.deepEqual(parseItemName('Scroll of  Mending'), { holder: 'scroll', rest: 'Mending' })
  assert.deepEqual(parseItemName('magic wand of quench'), { holder: 'wand', rest: 'quench' })
  for (const q of ['rapier', '+1', '+1 striking', 'scroll', 'wand of', '+10 pick', 'scroll case']) assert.equal(parseItemName(q), null, q)
})

test('resolveRunes: tiers, exact names, several property runes, and null when one cannot go on', () => {
  const ids = (w) => resolveRunes(ELIGIBLE, w)?.map((r) => [r.game_id, r.grade])
  assert.deepEqual(ids({ potency: 2, fundamental: { name: 'striking', tier: 1 }, property: 'greater flaming ghost touch' }), [['pot', 10], ['str', 12], ['fl', 15], ['gt', 4]])
  assert.deepEqual(ids({ potency: 1, property: 'giant killing' }), [['pot', 2], ['gk', 8]])
  assert.equal(ids({ potency: 1, property: 'cold iron' }), undefined)
  assert.equal(ids({ potency: 1, property: 'greater ghost touch' }), undefined) // it has one grade
  assert.equal(ids({ fundamental: { name: 'resilient', tier: 0 } }), undefined)
  assert.equal(resolveRunes({ runes: {} }, { potency: 1 }), null)
})

test('search: a runed weapon row carries the composed level and price, in both editions', async () => {
  const [row, ...more] = await searchBookItems('+1 striking pick', {}, fakeApi({ items: { pick: [PICK, { game_id: 'x', name: 'Oozepick', type: 'equipment' }] } }))
  assert.deepEqual(more, [])
  assert.deepEqual([row.name, row.level, row.price, row.compose.base], ['+1 Striking Pick', 4, '100.7 gp', 'pick'])
  assert.deepEqual([row.alternate.name, row.alternate.compose.base], ['+1 Striking Pick', 'pick-l'])
})

test('search: leading words that are property runes; an edition without the rune is dropped', async () => {
  const eligible = (path) => (path.includes('pick-l') ? ELIGIBLE : { runes: { ...ELIGIBLE.runes, property: [] } })
  const rows = await searchBookItems('+1 ghost touch pick', {}, fakeApi({ items: { pick: [PICK] }, eligible }))
  assert.deepEqual(rows.map((r) => [r.name, r.edition, r.alternate]), [['+1 Ghost Touch Pick', 'legacy', undefined]])
  assert.deepEqual(await searchBookItems('+1 cold iron pick', {}, fakeApi({ items: { pick: [PICK] } })), [])
})

test('search: the level filter means the composed level; the other filters go through', async () => {
  const api = fakeApi({ items: { pick: [PICK] } })
  assert.equal((await searchBookItems('+1 pick', { levelMin: '2', category: 'Weapons' }, api)).length, 1)
  assert.deepEqual(api.calls.find(([q]) => q === 'pick'), ['pick', { category: 'Weapons' }])
  assert.equal((await searchBookItems('+1 pick', { levelMin: '3' }, api)).length, 0)
})

test('search: a scroll of a spell, at the spell’s rank and in its edition; no cantrips', async () => {
  const spells = [
    { game_id: 'quench', name: 'Quench', level: 2, edition: 'legacy' },
    { game_id: 'light', name: 'Light', level: 1, edition: 'remastered', traits: ['Cantrip'] },
  ]
  const rows = await searchBookItems('scroll of quench', {}, fakeApi({ items: { 'magic scroll': [SCROLL] }, spells }))
  assert.deepEqual(rows.map((r) => [r.name, r.level, r.price, r.compose.base]), [['Scroll of Quench', 3, '12 gp', 'scroll-l']])
})

test('search: catalog rows still show when composing fails, and come first', async () => {
  const wand = { game_id: 'w', name: 'Wand of Quenching' }
  const api = fakeApi({ items: { 'wand of quench': [wand] } })
  api.suggestSpells = async () => { throw new Error('down') }
  assert.deepEqual(await searchBookItems('wand of quench', {}, api), [wand])
})

test('a picked row’s line names the base item; _compose is never sent', () => {
  const line = bookItemLine({ game_id: 'quench', compose: { base: 'scroll', name: 'Scroll of Quench' } })
  assert.equal(line.ref.game_id, 'scroll')
  assert.equal('_compose' in treasureLineInput({ ...line, qty: 1 }), false)
  assert.deepEqual(bookItemLine({ game_id: 'p', matched_variant: 'Minor' }), { ref: { game_id: 'p' }, variant: 'Minor', _compose: undefined })
})

// The view applies what the picked name asked for.
function mountLine(compose, { base, apply }) {
  const seen = { posts: [], lines: [] }
  const deps = {
    api: { entryFull: async () => base, templatesGet: async () => ELIGIBLE, applyItemPost: null },
    fetchEligible: async () => ELIGIBLE,
    applyItemEffect: async (a) => (seen.posts.push([a.effectGameId, a.grade]), apply(a)),
    SlotPicker: () => null,
    // Like the library's card: a chosen version's name heads it.
    Card: ({ data, variant }) => createElement('div', { 'data-testid': 'card' }, data.stat_block.variants?.[variant]?.name ?? data.name),
  }
  // As in the editor, a change comes back as the new line.
  const onChange = (t) => (seen.lines.push(t), rerender(el(t)))
  const el = (treasure) => createElement(ItemComposeView, { treasure, deps, onChange })
  const line = { ref: { game_id: 'b' }, qty: 1, variant: '', _compose: compose }
  const { rerender } = render(el(line))
  rerender(el({ ...line, qty: 3 })) // a qty typed while the runes are being added
  return seen
}
const WEAPON = { name: 'Pick', stat_block: { price: { value: 7, currency: 'sp' } } }
const RUNED = { name: '+1 Striking Pick', runes: { potency: 1, fundamental: { name: 'striking', tier: 0 }, property: '' } }

test('ItemComposeView adds the named runes once, priced and named, keeping edits made meanwhile', async () => {
  const seen = mountLine(RUNED, { base: WEAPON, apply: async () => ({ item: WEAPON, patches: [] }) })
  await waitFor(() => assert.equal(seen.lines.length, 1))
  const [line] = seen.lines
  assert.deepEqual(seen.posts, [['pot', 2], ['str', 4]])
  assert.deepEqual([line.qty, line._compose, line.ref.price_cp, line.ref.json.name], [3, undefined, 10070, '+1 Striking Pick'])
  await waitFor(() => assert.equal(screen.getByTestId('card').textContent, '+1 Striking Pick'))
})

test('ItemComposeView: a scroll line takes its rank’s version and price', async () => {
  const want = { name: 'Scroll of Quench', spell: { game_id: 'quench', name: 'Quench', rank: 2 } }
  const seen = mountLine(want, { base: SCROLL_FULL, apply: async () => ({ item: SCROLL_FULL, patches: [] }) })
  await waitFor(() => assert.equal(seen.lines.length, 1))
  const [line] = seen.lines
  assert.deepEqual([line.variant, line.ref.price_cp, line.ref.json.name], ['2nd-rank Scroll', 1200, 'Scroll of Quench'])
  await waitFor(() => assert.equal(document.querySelector('.variant-hint'), null))
  assert.equal(screen.getByTestId('card').textContent, 'Scroll of Quench')
})

test('ItemComposeView: a refused rune is said, the ones before it stay, under the item’s own name', async () => {
  const seen = mountLine(RUNED, {
    base: WEAPON,
    apply: async ({ effectGameId }) => {
      if (effectGameId === 'str') throw Object.assign(new Error('no'), { status: 409, body: 'not eligible' })
      return { item: WEAPON, patches: [] }
    },
  })
  assert.equal((await screen.findByTestId('apply-error')).textContent, 'Not allowed: not eligible')
  const [line] = seen.lines
  assert.deepEqual([line.ref.modifications.length, line.ref.json.name, line._compose], [1, 'Pick', undefined])
})
