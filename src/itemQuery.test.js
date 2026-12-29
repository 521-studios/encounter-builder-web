import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement, useState } from 'react'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { bookItemLine, noItem, parseItemName, pickedLine, resolveRunes, searchBookItems, applyAtRank, heldSpellRank, reapplyStack, versionRank } from './itemQuery.js'
import { monsterInput, treasureLineInput } from './model.js'
import LoadoutView from './components/LoadoutView.jsx'
import TreasureLine from './components/TreasureLine.jsx'
import { ItemCard } from '@521studios/pfsrd2-display'
import { treasureValueCp } from './budget.js'
import ItemComposeView from './components/ItemComposeView.jsx'

const realFetch = globalThis.fetch
const realWarn = console.warn
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
  console.warn = realWarn
})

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
      { name: '1st-rank Scroll', spell_rank: 1, level: 1, price: { value: 4, currency: 'gp', text: '4 gp' } },
      { name: '2nd-rank Scroll', spell_rank: 2, level: 3, price: { value: 12, currency: 'gp', text: '12 gp' } },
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
  assert.deepEqual([row.name, row.level, row.price, row.compose.base], ['+1 Striking Pick', 4, '100.7 gp', { game_id: 'pick' }])
  assert.deepEqual([row.alternate.name, row.alternate.compose.base], ['+1 Striking Pick', { game_id: 'pick-l' }])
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
  assert.deepEqual(rows.map((r) => [r.name, r.level, r.price, r.compose.base]), [['Scroll of Quench', 3, '12 gp', { game_id: 'scroll-l' }]])
})

test('search: a failed lookup is logged and costs only its own rows; catalog rows come first', async () => {
  const warned = []
  console.warn = (...a) => warned.push(a)
  const wand = { game_id: 'w', name: 'Wand of Quenching' }
  const api = fakeApi({ items: { 'wand of quench': [wand] } })
  api.suggestSpells = async () => { throw new Error('down') }
  assert.deepEqual(await searchBookItems('wand of quench', {}, api), [wand])
  assert.equal(warned.length, 1)

  const eligible = async (path) => {
    if (path.includes('/pick/')) throw new Error('500')
    return ELIGIBLE
  }
  const light = { game_id: 'light', name: 'Light Pick', type: 'weapons', edition: 'remastered', price_cp: 40 }
  const rows = await searchBookItems('+1 ghost touch pick', {}, fakeApi({ items: { pick: [PICK, light] }, eligible }))
  assert.deepEqual(rows.map((r) => [r.name, r.edition]), [['+1 Ghost Touch Pick', 'legacy'], ['+1 Ghost Touch Light Pick', 'remastered']])
  assert.equal(warned.length, 2)
})

test('search: property runes are checked per item, plain ones per kind; at most five bases', async () => {
  const bases = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ game_id: id, name: `Pick ${id}`, type: 'weapons', edition: 'remastered', price_cp: 1 }))
  const paths = []
  const eligible = (path) => {
    paths.push(path)
    return path.includes('/a/') ? { runes: { ...ELIGIBLE.runes, property: [] } } : ELIGIBLE
  }
  const api = fakeApi({ items: { pick: bases }, eligible })
  assert.deepEqual((await searchBookItems('+1 ghost touch pick', {}, api)).map((r) => r.game_id), ['b', 'c', 'd', 'e'])
  assert.equal(paths.length, 5)
  paths.length = 0
  assert.equal((await searchBookItems('+1 pick', {}, api)).length, 5)
  assert.equal(paths.length, 1)
})

test('search: bases that share a game_id are each checked for property runes', async () => {
  const bases = ['e1', 'e2'].map((entry_id) => ({ entry_id, game_id: 'shared', name: `Pick ${entry_id}`, type: 'weapons', edition: 'remastered', price_cp: 1 }))
  const eligible = (path) => (path.includes('/e1/') ? { runes: { ...ELIGIBLE.runes, property: [] } } : ELIGIBLE)
  const rows = await searchBookItems('+1 ghost touch pick', {}, fakeApi({ items: { pick: bases }, eligible }))
  assert.deepEqual(rows.map((r) => r.entry_id), ['e2'])
})

test('search: levelMax, unpriced parts, and the greater tier in the name', async () => {
  const api = fakeApi({ items: { pick: [PICK], club: [{ game_id: 'club', name: 'Club', type: 'weapons', edition: 'remastered' }] } })
  assert.equal((await searchBookItems('+1 striking pick', { levelMax: '3' }, api)).length, 0)
  assert.equal((await searchBookItems('+1 striking pick', { levelMax: '4' }, api)).length, 1)
  const [club] = await searchBookItems('+1 club', {}, api)
  assert.deepEqual([club.name, club.price, club.price_cp], ['+1 Club', undefined, undefined])
  assert.equal((await searchBookItems('+2 greater striking pick', {}, api))[0].name, '+2 Greater Striking Pick')
})

test('search: no focus spells, rituals or ranks the scroll has no version for', async () => {
  const spells = [
    { game_id: 'f', name: 'F', level: 1, edition: 'remastered', traits: ['Focus'] },
    { game_id: 'r', name: 'R', level: 1, edition: 'remastered', traits: ['Ritual'] },
    { game_id: 'nine', name: 'Nine', level: 9, edition: 'remastered' },
    { game_id: 'ok', name: 'Ok', level: 1, edition: 'remastered' },
  ]
  const rows = await searchBookItems('scroll of xx', {}, fakeApi({ items: { 'magic scroll': [SCROLL] }, spells }))
  assert.deepEqual(rows.map((r) => r.name), ['Scroll of Ok'])
})

test('resolveRunes: the longest matching property name wins', () => {
  const property = [{ game_id: 'short', name: 'Ghost', grades: grades([1, 1]) }, ...ELIGIBLE.runes.property]
  assert.deepEqual(resolveRunes({ runes: { ...ELIGIBLE.runes, property } }, { property: 'ghost touch' }).map((r) => r.game_id), ['gt'])
})

test('a picked row’s line names the base item; _compose is never sent', () => {
  const line = bookItemLine({ game_id: 'quench', compose: { base: { game_id: 'scroll' }, name: 'Scroll of Quench' } })
  assert.equal(line.ref.game_id, 'scroll')
  // Until the spell is on, the row saves as unfilled, and a gear line not at all.
  assert.deepEqual(treasureLineInput({ ...line, qty: 1 }), { ref: { game_id: '' }, variant: '', qty: 1 })
  assert.equal(monsterInput({ ref: { game_id: 'm' }, loadout: [{ ...line, qty: 1 }] }).loadout, undefined)
  assert.deepEqual(bookItemLine({ game_id: 'p', matched_variant: 'Minor' }), { ref: { game_id: 'p' }, variant: 'Minor', _compose: undefined })
})

// The view applies what the picked name asked for.
function mountLine(compose, { base, apply, eligible = async () => ELIGIBLE, entryFull = async () => base, disabled = false, Card, saved }) {
  const seen = { posts: [], lines: [] }
  const deps = {
    api: { entryFull, templatesGet: async () => ELIGIBLE, applyItemPost: null },
    fetchEligible: eligible,
    applyItemEffect: async (a) => (seen.posts.push([a.effectGameId, a.grade]), apply(a)),
    SlotPicker: ({ onNameChange }) => createElement('button', { onClick: () => onNameChange('Renamed') }, 'rename'),
    Card: Card || (({ data, heading }) => createElement('div', { 'data-testid': 'card' }, heading || data.name)),
  }
  // As in the editor, a change comes back as the new line.
  const onChange = (t) => (seen.lines.push(t), rerender(el(t)))
  const el = (treasure) => createElement(ItemComposeView, { treasure, deps, onChange, disabled })
  const line = saved || { ref: { game_id: 'b' }, qty: 1, variant: '', _compose: compose }
  const { rerender, unmount } = render(el(line))
  Object.assign(seen, { unmount, setLine: (t) => rerender(el(t)) })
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

test('a named runed item goes from search to stored ref by entry ids', async () => {
  const withIds = (r) => ({ ...r, entry_id: `e-${r.game_id}` })
  const { fundamental, property } = ELIGIBLE.runes
  const eligible = { runes: { fundamental: fundamental.map(withIds), property: property.map(withIds) } }
  const paths = []
  const api = fakeApi({ items: { pick: [{ ...PICK, entry_id: 'e-pick', alternate: undefined }] }, eligible: (p) => (paths.push(p), eligible) })
  const [row] = await searchBookItems('+1 ghost touch pick', {}, api)
  assert.ok(paths.length && paths.every((p) => p.includes('/e-pick/')), paths.join())
  const picked = bookItemLine(row)
  assert.deepEqual(picked.ref, { entry_id: 'e-pick', game_id: 'pick' })
  const seen = mountLine(null, { base: WEAPON, eligible: async () => eligible, apply: async () => ({ item: WEAPON, patches: [] }), saved: { ...picked, qty: 1 } })
  await waitFor(() => assert.equal(seen.lines.length, 1))
  assert.deepEqual(seen.posts, [['e-pot', 2], ['e-gt', 4]])
  const { base, modifications } = seen.lines[0].ref
  assert.deepEqual([base, modifications.map((m) => [m.effect_entry_id, m.effect_game_id])], [picked.ref, [['e-pot', 'pot'], ['e-gt', 'gt']]])
})

test('ItemComposeView: a scroll line takes its rank’s version and price', async () => {
  const want = { name: 'Scroll of Quench', spell: { game_id: 'quench', name: 'Quench', rank: 2 } }
  const seen = mountLine(want, { base: SCROLL_FULL, apply: async () => ({ item: SCROLL_FULL, patches: [] }) })
  await waitFor(() => assert.equal(seen.lines.length, 1))
  const [line] = seen.lines
  assert.deepEqual([line.variant, line.ref.price_cp, line.ref.json.name], ['2nd-rank Scroll', 1200, 'Scroll of Quench'])
  await waitFor(() => assert.equal(document.querySelector('.variant-hint'), null))
  assert.equal(screen.getByTestId('card').textContent, 'Scroll of Quench')
  assert.equal(seen.posts.length, 1, 'already at its version\'s rank, so not applied again')
})

test('ItemComposeView: a refused rune is said, the ones before it stay, under the item’s own name', async () => {
  const seen = mountLine(RUNED, {
    base: WEAPON,
    apply: async ({ effectGameId }) => {
      if (effectGameId === 'str') throw Object.assign(new Error('no'), { status: 409, body: 'not eligible' })
      return { item: WEAPON, patches: [] }
    },
  })
  assert.equal((await screen.findByTestId('apply-error')).textContent, "Couldn't make +1 Striking Pick. Not allowed: not eligible")
  const [line] = seen.lines
  assert.deepEqual([line.ref.modifications.length, line.ref.json.name, line._compose], [1, 'Pick', undefined])
})

test('ItemComposeView: runes that do not fit are said; a base that cannot load stops waiting', async () => {
  const none = mountLine(RUNED, { base: WEAPON, eligible: async () => ({ runes: {} }) })
  assert.equal((await screen.findByTestId('apply-error')).textContent, "Couldn't make +1 Striking Pick. These runes don't fit this item.")
  assert.deepEqual([none.posts, none.lines[0].ref, none.lines[0]._compose], [[], { game_id: 'b' }, undefined])
  cleanup()
  const lost = mountLine(RUNED, { entryFull: async () => { throw new Error('gone') } })
  await screen.findByText(/Could not load item: \+1 Striking Pick: /)
  assert.deepEqual([lost.lines.length, lost.lines[0].ref, lost.lines[0]._compose], [1, { game_id: 'b' }, undefined])
})

test('ItemComposeView: says it is adding, with Customize hidden; unmounting part-way writes nothing', async () => {
  let go
  const gate = new Promise((r) => (go = r))
  const apply = async () => (await gate, { item: SCROLL_FULL, patches: [] })
  const seen = mountLine(RUNED, { base: SCROLL_FULL, apply })
  assert.equal((await screen.findByText(/Adding/)).textContent, 'Adding +1 Striking Pick…')
  assert.equal(screen.queryByTestId('customize-item'), null)
  assert.equal(document.querySelector('.variant-hint'), null)
  await waitFor(() => assert.equal(seen.posts.length, 1))
  seen.unmount()
  go()
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual([seen.posts.length, seen.lines], [1, []]) // the second rune is never asked for
})

test('ItemComposeView: another base picked part-way is not left busy or overwritten', async () => {
  const seen = mountLine(RUNED, { base: WEAPON, apply: () => new Promise(() => {}) })
  await waitFor(() => assert.equal(seen.posts.length, 1))
  seen.setLine({ ref: { game_id: 'other' }, qty: 1, variant: '' })
  await screen.findByTestId('customize-item')
  assert.equal(screen.queryByText(/Adding/), null)
  assert.deepEqual(seen.lines, [])
})

test('ItemComposeView: a read-only line is never composed', async () => {
  const seen = mountLine(RUNED, { base: WEAPON, disabled: true })
  await screen.findByTestId('card')
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual([seen.posts, seen.lines], [[], []])
})

test('Customize: a version and qty changed while a rune is applied are kept, and price the item', async () => {
  const base = { name: 'Staff', stat_block: { variants: [{ name: 'A', price: { value: 10, currency: 'gp' } }, { name: 'B', price: { value: 500, currency: 'gp' } }] } }
  let go
  const gate = new Promise((r) => (go = r))
  const lines = []
  const deps = {
    api: { entryFull: async () => base },
    fetchEligible: async () => ELIGIBLE,
    applyItemEffect: async () => (await gate, { item: base, patches: [] }),
    SlotPicker: ({ onApply }) => createElement('button', { onClick: () => onApply({ game_id: 'gt', name: 'Ghost Touch' }, { grade: 4 }) }, 'apply'),
    Card: () => createElement('div', { 'data-testid': 'card' }),
  }
  const el = (treasure) => createElement(ItemComposeView, { treasure, deps, onChange: (t) => lines.push(t) })
  const line = { ref: { game_id: 'b' }, qty: 1, variant: 'A' }
  const { rerender } = render(el(line))
  fireEvent.click(await screen.findByTestId('customize-item'))
  fireEvent.click(await screen.findByText('apply'))
  rerender(el({ ...line, qty: 2, variant: 'B' }))
  go()
  await waitFor(() => assert.equal(lines.length, 1))
  assert.deepEqual([lines[0].qty, lines[0].variant, lines[0].ref.price_cp], [2, 'B', 57500])
})

// The real pickers, over a fake API.
async function pickRow(element) {
  globalThis.fetch = async (url) => {
    const u = new URL(String(url), 'http://x')
    const body = u.pathname.endsWith('/eligible') ? ELIGIBLE : u.searchParams.get('q') === 'pick' ? [PICK] : []
    return { ok: true, status: 200, text: async () => JSON.stringify(body) }
  }
  render(element)
  fireEvent.change(screen.getByTestId('item-search'), { target: { value: '+1 striking pick' } })
  fireEvent.click(await screen.findByTestId('item-search-result', {}, { timeout: 2000 }))
}
test('the treasure and equipment pickers offer the composed row and pass it on', async () => {
  let line
  const empty = { ref: { game_id: '' }, qty: 2, variant: '' }
  await pickRow(createElement(TreasureLine, { treasure: empty, creatures: [], onChange: (t) => (line = t), onRemove: () => {} }))
  assert.deepEqual([line.ref.game_id, line.qty, line._compose.name], ['pick', 2, '+1 Striking Pick'])
  cleanup()
  let loadout
  await pickRow(createElement(LoadoutView, { loadout: [{ ...empty, _key: 'k' }], onChange: (l) => (loadout = l) }))
  assert.deepEqual([loadout[0].ref.game_id, loadout[0].qty, loadout[0]._compose.name], ['pick', 2, '+1 Striking Pick'])
})

// 755a: the books sell arrows in tens, and a row counts single pieces.
const pack = (name, note) => ({ name, stat_block: { price: { value: 1, currency: 'sp', text: '1 sp', modifiers: note ? [{ name: note }] : [] } } })
// The catalog these tests search and load: any query finds the item of that name.
function serve(items) {
  globalThis.fetch = async (url) => {
    const u = new URL(String(url), 'http://x')
    const q = u.searchParams.get('q')
    const body = q ? [{ game_id: q, name: q, type: 'equipment' }] : await items[Object.keys(items).find((k) => u.pathname.includes(k))]
    return { ok: Boolean(body), status: body ? 200 : 404, text: async () => JSON.stringify(body || {}) }
  }
}
async function pickItem(q) {
  fireEvent.change(await screen.findByTestId('item-search'), { target: { value: q } })
  fireEvent.click(await screen.findByTestId('item-search-result', {}, { timeout: 2000 }))
}

test('a picked pack starts at its size, and any other number is left alone', async () => {
  serve({ arrows: pack('Arrows', 'price for 10'), piercer: pack('Bolts', 'price for 5'), magazine: pack('Magazine', 'price for 5 bolts'), dart: pack('Dart') })
  const qty = async (game_id, was = 1) => ({ qty: was, ...(await pickedLine({ game_id }, was)) }).qty
  assert.deepEqual([await qty('arrows'), await qty('piercer'), await qty('magazine'), await qty('dart')], [10, 5, 1, 1])
  assert.equal(await qty('arrows', 3), 3) // the GM's number
  await assert.rejects(pickedLine({ game_id: 'lost' }, 1)) // never one arrow for want of an answer
})

test('taking the item off takes our pack size with it, but not a number the GM typed', () => {
  const filled = { ref: { game_id: 'arrows' }, variant: '', qty: 10, _packQty: 10 }
  assert.equal(noItem(filled).qty, 1)
  assert.equal(noItem({ ...filled, qty: 20 }).qty, 20)
  assert.equal({ ...filled, ...noItem({ ...filled, _packQty: undefined }) }.qty, 10)
  assert.deepEqual(treasureLineInput(filled), { ref: { game_id: 'arrows' }, variant: '', qty: 10 }) // nothing client-only is sent
})

test('the row takes the item only once its pack size is known, on the rows as they are by then', async () => {
  let load
  serve({ arrows: new Promise((r) => (load = r)), rope: pack('Rope') })
  const empty = (_key) => ({ _key, ref: { game_id: '' }, qty: 1, variant: '' })
  const seen = []
  const el = (loadout) => createElement(LoadoutView, { loadout, onChange: (l) => seen.push(l) })
  const { rerender, unmount } = render(el([empty('a')]))
  await pickItem('arrows')
  assert.equal((await screen.findByText('Adding arrows…')).getAttribute('role'), 'status')
  assert.deepEqual(seen, []) // so no save can hold a single arrow
  const other = { _key: 'b', ref: { json: { name: 'Club' } }, qty: 4, variant: '' }
  rerender(el([empty('a'), other])) // a row added meanwhile
  load(pack('Arrows', 'price for 10'))
  await waitFor(() => assert.equal(seen.length, 1))
  assert.deepEqual(seen[0].map((x) => [x._key, x.qty]), [['a', 10], ['b', 4]])
  assert.equal(monsterInput({ ref: { game_id: 'm' }, loadout: seen[0] }).loadout[0].qty, 10)
  // Closing the list before the lookup is back drops the pick: the row still reads as empty.
  unmount()
  serve({ arrows: new Promise((r) => (load = r)) })
  const closed = render(el([empty('a')]))
  await pickItem('arrows')
  closed.unmount()
  load(pack('Arrows', 'price for 10'))
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(seen.length, 1)
})

test('a failed lookup leaves the row empty and says so; the newest pick wins', async () => {
  const seen = []
  const line = { _key: 'a', ref: { game_id: '' }, qty: 1, variant: '' }
  render(createElement(LoadoutView, { loadout: [line], onChange: ([l]) => seen.push(l) }))
  serve({})
  await pickItem('arrows')
  assert.match((await screen.findByRole('alert')).textContent, /^Couldn't add arrows: .*Pick it again\.$/)
  assert.equal(screen.queryByText('Adding arrows…'), null)
  assert.ok(screen.getByRole('alert').compareDocumentPosition(screen.getByTestId('item-search')) & 4) // above the list to pick from
  assert.deepEqual(seen, [])
  // Arrows again, slow this time, then rope before it is back.
  let load
  serve({ arrows: new Promise((r) => (load = r)), rope: pack('Rope') })
  fireEvent.click(screen.getByTestId('item-search-result'))
  await screen.findByText('Adding arrows…')
  assert.equal(screen.queryByRole('alert'), null)
  fireEvent.change(screen.getByTestId('item-search'), { target: { value: 'rope' } })
  await waitFor(() => assert.match(screen.getByTestId('item-search-result').textContent, /rope/), { timeout: 2000 })
  fireEvent.click(screen.getByTestId('item-search-result'))
  await waitFor(() => assert.deepEqual(seen.map((l) => l.ref.game_id), ['rope']))
  load(pack('Arrows', 'price for 10'))
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(seen.map((l) => l.ref.game_id), ['rope'])
})

for (const [where, qtyLabel, open] of [
  ['treasure', 'Qty', (line, set) => createElement(TreasureLine, { treasure: line, creatures: [], onChange: set, onRemove: () => {} })],
  ['equipment', 'loadout qty', (line, set) => createElement(LoadoutView, { loadout: [line], onChange: ([l]) => set(l) })],
]) {
  test(`a ${where} row: picking Arrows makes it 10, a typed 10 survives changing the item`, async () => {
    serve({ arrows: pack('Arrows', 'price for 10'), rope: pack('Rope') })
    const Row = () => {
      const [line, set] = useState({ _key: 'k', ref: { game_id: '' }, qty: 1, variant: '' })
      return open(line, set)
    }
    render(createElement(Row))
    const qty = () => screen.getByLabelText(qtyLabel).value
    await pickItem('arrows')
    await waitFor(() => assert.equal(qty(), '10'))
    fireEvent.click(screen.getByText('change item'))
    await pickItem('rope')
    await screen.findByText('Rope')
    assert.equal(qty(), '1')
    fireEvent.click(screen.getByText('change item'))
    await pickItem('arrows')
    await waitFor(() => assert.equal(qty(), '10'))
    fireEvent.change(screen.getByLabelText(qtyLabel), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText(qtyLabel), { target: { value: '10' } })
    fireEvent.click(screen.getByText('change item'))
    await pickItem('rope')
    await screen.findByText('Rope')
    assert.equal(qty(), '10')
  })
}

test('ItemComposeView: a failed load writes nothing for a plain line, or once unmounted', async () => {
  const entryFull = async () => { throw new Error('gone') }
  const plain = mountLine(undefined, { entryFull })
  await screen.findByText('Could not load item: gone')
  assert.deepEqual(plain.lines, [])
  cleanup()
  const left = mountLine(RUNED, { entryFull })
  left.unmount()
  await new Promise((r) => setTimeout(r, 20))
  assert.deepEqual(left.lines, [])
})

test('the real card: changing a scroll’s version keeps its name, lists the real versions, and re-prices the line', async () => {
  const want = { name: 'Scroll of Quench', spell: { game_id: 'quench', name: 'Quench', rank: 1 } }
  const opts = { base: SCROLL_FULL, apply: async () => ({ item: SCROLL_FULL, patches: [] }), Card: ItemCard }
  const heading = () => document.querySelector('.Monster__name').textContent
  const listed = () => [...document.querySelectorAll('.Monster__variant-name')].map((n) => n.textContent)
  const total = (line) => treasureValueCp([{ ...line, qty: 1 }], null, () => null)
  const seen = mountLine(want, opts)
  await waitFor(() => assert.equal(heading(), 'Scroll of Quench'))
  assert.deepEqual(total(seen.lines.at(-1)), { cp: 400, unpriced: [] })

  const choose = (name) => {
    fireEvent.click(screen.getByText('change version'))
    assert.deepEqual([heading(), listed()], ['Scroll of Quench', ['1st-rank Scroll', '2nd-rank Scroll']])
    fireEvent.click(screen.getByText(name))
    assert.equal(heading(), 'Scroll of Quench')
  }
  choose('2nd-rank Scroll')
  const saved = seen.lines.at(-1)
  assert.deepEqual([saved.variant, total(saved).cp], ['2nd-rank Scroll', 1200])
  assert.match(document.querySelector('.Monster').textContent, /Item 3.*12 gp/)

  // After a reload the price holds, and the version can still be changed back.
  cleanup()
  const again = mountLine(undefined, { ...opts, saved })
  await waitFor(() => assert.equal(heading(), 'Scroll of Quench'))
  choose('1st-rank Scroll')
  assert.equal(total(again.lines.at(-1)).cp, 400)
  // A later edit keeps the new version's price.
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('rename'))
  assert.deepEqual([again.lines.at(-1).ref.json.name, total(again.lines.at(-1)).cp], ['Renamed', 400])
})

test('changing a version re-prices the base only; a rune keeps its own price', async () => {
  const price = (value) => ({ value, currency: 'gp', text: `${value} gp` })
  const base = { name: 'Blade', stat_block: { variants: [{ name: 'Plain', price: price(10) }, { name: 'Fine', price: price(500) }] } }
  const saved = {
    ref: { base: { game_id: 'b' }, modifications: [{ effect_game_id: 'pot', effect_name: 'Weapon Potency', grade: 2, price_cp: 3500, price_mode: 'add' }], json: base, price_cp: 4500 },
    qty: 1,
    variant: 'Plain',
  }
  const seen = mountLine(undefined, { base, saved, apply: async () => ({ item: base, patches: [] }), Card: ItemCard })
  fireEvent.click(await screen.findByText('change version'))
  fireEvent.click(screen.getByText('Fine'))
  const { ref } = seen.lines.at(-1)
  assert.deepEqual([ref.modifications[0].price_cp, ref.price_cp], [3500, 53500])
})

test('applyAtRank: sends the rank, drops it on a 409 only, and passes a real refusal on', async () => {
  const run = async (rank, statuses) => {
    const calls = []
    const apply = async (args) => {
      calls.push(args)
      const status = statuses.shift()
      if (status) throw Object.assign(new Error(String(status)), { status })
      return 'ok'
    }
    const result = await applyAtRank(apply, { item: 1 }, rank).catch((e) => e.status)
    return [result, ...calls]
  }
  assert.deepEqual(await run(undefined, []), ['ok', { item: 1 }])
  assert.deepEqual(await run(3, []), ['ok', { item: 1, rank: 3 }])
  assert.deepEqual(await run(1, [409]), ['ok', { item: 1, rank: 1 }, { item: 1 }])
  assert.deepEqual(await run(1, [409, 409]), [409, { item: 1, rank: 1 }, { item: 1 }])
  assert.deepEqual(await run(3, [500]), [500, { item: 1, rank: 3 }])
})

test('reapplyStack: a 409 leaves only that effect out; other failures and no onRefused throw (wmaa)', async () => {
  const entries = ['a', 'b', 'c'].map((n) => ({ effect: { game_id: n, name: n } }))
  const apply = (status) => async ({ effectGameId, item }) => {
    if (effectGameId === 'b') throw Object.assign(new Error('x'), { status })
    return { item: { on: [...(item.on || []), effectGameId] } }
  }
  const refused = []
  const done = await reapplyStack({}, entries, '', apply(409), (x) => refused.push(x.effect.name))
  assert.deepEqual([done.at(-1).item.on, refused], [['a', 'c'], ['b']])
  await assert.rejects(reapplyStack({}, entries, '', apply(500), () => {}), { status: 500 })
  await assert.rejects(reapplyStack({}, entries, '', apply(409)), { status: 409 })
})

test('reapplyStack: each effect goes on the one before, with its own options; only the spell gets the version\'s rank', async () => {
  const base = { stat_block: { variants: [{ name: '3rd', spell_rank: 3 }] } }
  const calls = []
  const apply = async (args) => (calls.push(args), { item: `after ${args.effectGameId}`, patches: [args.effectGameId], ...(args.grade ? { applied: 'Resolved' } : {}) })
  const entries = [
    { effect: { game_id: 'iron', name: 'Iron' }, grade: 'low', form: 'buckler', price_mode: 'replace-base' },
    { effect: { entry_id: 'm1', game_id: 'mending', name: 'Mending' }, grade: null, form: null, price_mode: 'set', price_cp: 5 },
  ]
  const done = await reapplyStack(base, entries, '3rd', apply)
  assert.deepEqual(calls, [
    { item: base, effectGameId: 'iron', grade: 'low', form: 'buckler', price: 'replace' },
    { item: 'after iron', effectGameId: 'm1', grade: undefined, form: undefined, price: undefined, rank: 3 },
  ])
  assert.deepEqual(done, [
    { ...entries[0], applied: 'Resolved', item: 'after iron', patches: ['iron'], version: '3rd' },
    { ...entries[1], applied: 'Mending', item: 'after m1', patches: ['m1'], version: '3rd' },
  ])
  assert.equal((await reapplyStack(base, entries.slice(1), undefined, apply))[0].version, '')
})

test('versionRank and heldSpellRank: undefined when there is no version or no spell', () => {
  const item = { stat_block: { variants: [{ name: '3rd', spell_rank: 3 }, { name: 'Greater' }], spell_slots: { spell: { rank: 2 } } } }
  assert.deepEqual([versionRank(item, '3rd'), versionRank(item, 'Greater'), versionRank(item, 'none'), versionRank(item, ''), versionRank(null, '3rd')], [3, undefined, undefined, undefined, undefined])
  assert.deepEqual([heldSpellRank(item), heldSpellRank({ stat_block: {} }), heldSpellRank(undefined)], [2, undefined, undefined])
})
