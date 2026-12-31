import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { useState } from 'react'
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import ItemComposeView from './ItemComposeView.jsx'
import { ItemSlotPicker } from '@521studios/pfsrd2-display'

afterEach(() => cleanup())

// ItemComposeView is integration glue over the pfsrd2 client + the library's
// ItemSlotPicker/apply machinery. Node 24 has no unflagged test:mock.module, so the
// component takes a `deps` bag (default = the real client/library); here we inject
// fakes: a stub SlotPicker that surfaces the callbacks as plain controls, a stub Card
// that just shows the item name, and controllable async apply/eligible fakes. The pure
// transforms (customizedItem/mergeItemPatches/buildItemRef) run for real. (j54u)

const BASE = { name: 'Longsword', stat_block: {} }

function StubPicker({ name, stack, onApply, onRemoveLast, onClearAll, onNameChange }) {
  return (
    <div data-testid="picker">
      <span data-testid="stack-len">{stack.length}</span>
      <input aria-label="item name" value={name} onChange={(e) => onNameChange(e.target.value)} />
      <button onClick={() => onApply({ game_id: 'Rune:striking', name: 'Striking' }, { grade: 2 })}>apply</button>
      <button onClick={onRemoveLast}>removeLast</button>
      <button onClick={onClearAll}>clearAll</button>
    </div>
  )
}
function StubCard({ data }) {
  return <div data-testid="card">{data?.name}</div>
}

function makeDeps(overrides = {}) {
  return {
    api: {
      entryFull: async () => BASE,
      applyItemPost: async () => ({}),
      templatesGet: async () => ({}),
      suggestSpells: async () => [],
    },
    fetchEligible: async () => ({ groups: [] }), // truthy → the picker opens
    applyItemEffect: async () => ({
      item: { name: 'Striking Longsword', stat_block: {} },
      patches: [{ change_category: 'x' }],
      applied: 'Striking',
    }),
    SlotPicker: StubPicker,
    Card: StubCard,
    ...overrides,
  }
}

// Mount a pristine item and open the Customize panel (base load + eligibility both async).
async function openPicker(onChange, deps) {
  render(<ItemComposeView treasure={{ ref: { game_id: 'Weapons:1' } }} onChange={onChange} deps={deps} />)
  await screen.findByTestId('card') // base item loaded
  fireEvent.click(screen.getByTestId('customize-item'))
  await screen.findByTestId('picker') // eligibility loaded → panel open
}

test('ItemComposeView surfaces a 409 boundary refusal INLINE, keeping the compose panel (2zi8)', async () => {
  const deps = makeDeps({
    applyItemEffect: async () => {
      const e = new Error('nope')
      e.status = 409
      e.body = '{"error":"ineligible: this rune is not eligible for this item"}'
      throw e
    },
  })
  await openPicker(() => {}, deps)
  fireEvent.click(screen.getByText('apply'))
  // A boundary refusal is non-fatal: it shows inline as "Not allowed: <reason>" (no
  // "Could not load item" load-error wrapper) and the compose panel stays put. (2zi8)
  const err = await screen.findByTestId('apply-error')
  assert.equal(err.textContent, 'Not allowed: this rune is not eligible for this item')
  assert.doesNotMatch(document.body.textContent, /Could not load item/)
  assert.ok(screen.getByTestId('picker'), 'the compose panel remains open after a refusal')
})

test('Customize says it is loading, then that it could not or opens the picker, and keeps the focus (2zi8, xfizj)', async () => {
  let answer
  const deps = makeDeps({ fetchEligible: () => new Promise((ok, fail) => { answer = { ok, fail } }) })
  render(<ItemComposeView treasure={{ ref: { game_id: 'Weapons:1' } }} onChange={() => {}} deps={deps} />)
  await screen.findByTestId('card') // base item still renders
  const panel = screen.getByRole('group', { name: 'Customize' })
  const loading = () => {
    assert.equal(screen.getByRole('status').textContent, 'Loading what can be added…')
    assert.equal(document.activeElement, panel)
  }
  fireEvent.click(screen.getByTestId('customize-item'))
  loading()
  await act(async () => answer.fail(new Error('Failed to fetch')))
  assert.equal(screen.getByRole('alert').textContent, 'Couldn’t load what can be added to this item. Try again')
  assert.equal(screen.queryByRole('status'), null)
  assert.ok(screen.getByTestId('card'))
  const again = screen.getByRole('button', { name: 'Try again' })
  assert.equal(document.activeElement, again)

  fireEvent.click(again)
  loading()
  assert.equal(screen.queryByRole('alert'), null)
  await act(async () => answer.ok({ groups: [] }))
  assert.ok(panel.contains(screen.getByTestId('picker')))
  assert.equal(document.activeElement, panel)
  assert.equal(screen.queryByRole('status'), null)
})

test('options that fail to load for an item since swapped say nothing on the new one (xfizj)', async () => {
  let fail
  const deps = makeDeps({ fetchEligible: () => new Promise((_, no) => { fail = no }) })
  const view = (id) => <ItemComposeView treasure={{ ref: { game_id: id } }} onChange={() => {}} deps={deps} />
  const { rerender } = render(view('Weapons:1'))
  fireEvent.click(await screen.findByTestId('customize-item'))
  rerender(view('Weapons:2'))
  await screen.findByTestId('customize-item')
  await act(async () => fail(new Error('Failed to fetch')))
  assert.equal(screen.queryByRole('alert'), null)
  assert.ok(screen.getByTestId('customize-item'))
})

test('ItemComposeView persists a derived ref on apply, then reverts to pristine on remove', async () => {
  const refs = []
  await openPicker((t) => refs.push(t.ref), makeDeps())

  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  const derived = refs.at(-1)
  assert.equal(derived.base.game_id, 'Weapons:1')
  assert.equal(derived.modifications.length, 1)
  assert.equal(derived.modifications[0].effect_game_id, 'Rune:striking')
  assert.equal(derived.modifications[0].grade, 2) // graded rune carries its grade

  // Removing the only modification returns a pristine { game_id } ref (no modifications).
  fireEvent.click(screen.getByText('removeLast'))
  await waitFor(() => assert.equal(refs.length, 2))
  assert.deepEqual(refs.at(-1), { game_id: 'Weapons:1' })
})

// quck.5.4: two entries can share a game_id, so every lookup and write has the entry id.
test('ItemComposeView looks up and stores items and effects by entry id', async () => {
  const refs = []
  const calls = []
  const rune = { entry_id: 'r1', game_id: 'Rune:striking', name: 'Striking', grades: [{ level: 4, price_cp: 6500 }] }
  const other = { ...rune, entry_id: 'r0', name: 'Not it', grades: [{ level: 4, price_cp: 1 }] }
  const base = makeDeps()
  const deps = makeDeps({
    api: { ...base.api, entryFull: async (id) => (calls.push(id), { ...BASE, stat_block: { price: { text: '1 gp', value: 1, currency: 'gp' } } }) },
    fetchEligible: async ({ itemGameId }) => (calls.push(itemGameId), { runes: { fundamental: [other, rune], property: [] } }),
    applyItemEffect: async (a) => (calls.push(`${a.itemGameId}+${a.effectGameId}`), base.applyItemEffect()),
    SlotPicker: ({ onApply }) => <button onClick={() => onApply(rune, { grade: 4 })}>apply</button>,
  })
  const ref = { entry_id: 'w1', game_id: 'Weapons:1' }
  const { unmount } = render(<ItemComposeView treasure={{ ref }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  assert.deepEqual(calls, ['w1', 'w1', 'w1+r1'])
  assert.deepEqual(refs[0].base, ref)
  const [mod] = refs[0].modifications
  assert.deepEqual([mod.effect_entry_id, mod.effect_game_id, mod.price_cp], ['r1', 'Rune:striking', 6500])
  unmount()
  calls.length = 0
  render(<ItemComposeView treasure={{ ref: refs[0] }} onChange={() => {}} deps={deps} />)
  await screen.findByTestId('card')
  assert.deepEqual(calls, ['w1', 'w1+r1'], 'and again when it’s opened later')
})

test('a spell on a scroll, and then another version, keep every entry id', async () => {
  const refs = []
  const version = (rank, value) => ({ name: `rank ${rank}`, spell_rank: rank, price: { value, currency: 'gp' } })
  const SCROLL = { name: 'Magic Scroll', stat_block: { variants: [version(1, 4), version(3, 30)] } }
  const deps = makeDeps({
    api: { ...makeDeps().api, entryFull: async () => SCROLL },
    applyItemEffect: async () => ({ item: SCROLL, patches: [] }),
    SlotPicker: ({ onApplySpell }) => <button onClick={() => onApplySpell({ entry_id: 'q1', game_id: 'shared', name: 'Quench', level: 3 })}>applySpell</button>,
    Card: ({ data, onVariantChange }) => <button data-testid="card" onClick={() => onVariantChange(0)}>{data.name}</button>,
  })
  const ref = { entry_id: 's1', game_id: 'scroll' }
  render(<ItemComposeView treasure={{ ref }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  await waitFor(() => assert.equal(refs.length, 1))
  fireEvent.click(screen.getByTestId('card'))
  assert.deepEqual(refs.map((r) => r.price_cp), [3000, 400])
  for (const r of refs) assert.deepEqual([r.base, r.modifications[0].effect_entry_id, r.modifications[0].effect_game_id], [ref, 'q1', 'shared'])
})

test('ItemComposeView clearAll empties the stack (pristine ref)', async () => {
  const refs = []
  await openPicker((t) => refs.push(t.ref), makeDeps())
  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  fireEvent.click(screen.getByText('clearAll'))
  await waitFor(() => assert.equal(refs.length, 2))
  assert.deepEqual(refs.at(-1), { game_id: 'Weapons:1' })
})

test('ItemComposeView overlays the custom name onto the composed item and persists it', async () => {
  const refs = []
  await openPicker((t) => refs.push(t.ref), makeDeps())

  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))

  fireEvent.change(screen.getByLabelText('item name'), { target: { value: 'Bane of Goblins' } })
  await waitFor(() => assert.equal(refs.length, 2))
  // The name is overlaid onto the resolved json snapshot (the composed item), not the base.
  assert.equal(refs.at(-1).json.name, 'Bane of Goblins')
  // And the rendered card shows the overlaid name (customizedItem).
  assert.equal(screen.getByTestId('card').textContent, 'Bane of Goblins')
})

test('ItemComposeView composes the treasure price: base + applied rune grade price_cp → ref.price_cp (4den)', async () => {
  const refs = []
  const deps = makeDeps({
    // base 1 gp = 100 cp (entryFull lives under deps.api, so override the whole api bag)
    api: { entryFull: async () => ({ name: 'Longsword', stat_block: { price: { value: 1, currency: 'gp' } } }), applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    // eligibility now carries structured price_cp per grade; the stub applies Rune:striking @ grade(level) 2
    fetchEligible: async () => ({
      runes: {
        fundamental: [{ game_id: 'Rune:striking', name: 'Striking', grades: [{ level: 2, price_cp: 6500 }] }],
        property: [],
      },
    }),
  })
  await openPicker((t) => refs.push(t.ref), deps)
  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  const ref = refs.at(-1)
  assert.equal(ref.modifications[0].price_cp, 6500) // the grade price rode into the modification
  assert.equal(ref.price_cp, 6600) // base 100 + striking 6500, composed total in copper
})

test('ItemComposeView leaves ref.price_cp unset when the applied component has no price (4den)', async () => {
  const refs = []
  const deps = makeDeps({
    api: { entryFull: async () => ({ name: 'Longsword', stat_block: { price: { value: 1, currency: 'gp' } } }), applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    // the applied rune isn't in eligibility (or carries no price_cp) → component price null
    fetchEligible: async () => ({ runes: { fundamental: [], property: [] } }),
  })
  await openPicker((t) => refs.push(t.ref), deps)
  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  const ref = refs.at(-1)
  assert.equal(ref.modifications[0].price_cp, null)
  assert.equal(ref.price_cp, undefined) // one unpriced component → no composed total
})

test('ItemComposeView prices a scroll/wand by its spell-rank variant — set mode, base has no standalone price (qeai)', async () => {
  const refs = []
  // A Magic Scroll holder: no standalone price, a price variant per spell rank.
  const SCROLL = {
    name: 'Magic Scroll',
    stat_block: {
      variants: [
        { name: '2nd-rank Scroll', spell_rank: 2, price: { value: 12, currency: 'gp' } },
        { name: '3rd-rank Scroll', spell_rank: 3, price: { value: 30, currency: 'gp' } },
      ],
    },
  }
  function SpellPicker({ onApplySpell }) {
    // The spell search row carries `level` = the spell's rank (here Fireball, rank 3).
    return <button onClick={() => onApplySpell({ game_id: 'spell:fireball', name: 'Fireball', level: 3 })}>applySpell</button>
  }
  const deps = makeDeps({
    api: { entryFull: async () => SCROLL, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    fetchEligible: async () => ({ spells: { holder: 'scroll' } }), // truthy → the picker opens
    applyItemEffect: async () => ({ item: { name: 'Scroll of Fireball', stat_block: {} }, patches: [], applied: 'Fireball' }),
    SlotPicker: SpellPicker,
  })
  render(<ItemComposeView treasure={{ ref: { game_id: 'equipment:scroll' } }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  await waitFor(() => assert.equal(refs.length, 1))
  const ref = refs.at(-1)
  assert.equal(ref.modifications[0].price_mode, 'set')
  assert.equal(ref.modifications[0].price_cp, 3000) // rank-3 scroll variant = 30 gp
  assert.equal(ref.price_cp, 3000) // the rank price IS the total; the base (no price) is not added
})

test('a reloaded scroll keeps its set-mode rank price on a later edit — no revert to additive (qeai)', async () => {
  const refs = []
  const SCROLL = { name: 'Magic Scroll', stat_block: { variants: [{ name: '3rd-rank Scroll', spell_rank: 3, price: { value: 30, currency: 'gp' } }] } }
  const deps = makeDeps({
    api: { entryFull: async () => SCROLL, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    applyItemEffect: async () => ({ item: { name: 'Scroll of Fireball', stat_block: {} }, patches: [], applied: 'Fireball' }),
  })
  // An ALREADY-composed scroll: the persisted modification carries price_mode:'set'. The
  // rebuild must restore that mode so a later persist keeps the rank price as the total,
  // not base(null)+price. (Eligibility isn't refetched on reload — the mode must survive.)
  const treasure = {
    ref: {
      base: { game_id: 'equipment:scroll' },
      modifications: [{ effect_game_id: 'spell:fireball', effect_name: 'Fireball', grade: null, price_cp: 3000, price_mode: 'set' }],
      json: { name: 'Scroll of Fireball', stat_block: {} },
    },
  }
  render(<ItemComposeView treasure={treasure} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  await screen.findByTestId('picker')
  // A later edit (rename) triggers a persist off the reloaded stack.
  fireEvent.change(screen.getByLabelText('item name'), { target: { value: 'Scorching Scroll' } })
  await waitFor(() => assert.equal(refs.length, 1))
  assert.equal(refs.at(-1).modifications[0].price_mode, 'set') // mode survived the reload
  assert.equal(refs.at(-1).price_cp, 3000) // set price still wins — not reverted to additive
})

test('a holder spell with no matching rank variant (out-of-range) leaves the line unpriced (qeai)', async () => {
  const refs = []
  const SCROLL = { name: 'Magic Scroll', stat_block: { variants: [{ name: '3rd-rank Scroll', spell_rank: 3, price: { value: 30, currency: 'gp' } }] } }
  function SpellPicker({ onApplySpell }) {
    return <button onClick={() => onApplySpell({ game_id: 'spell:wish', name: 'Wish', level: 9 })}>applySpell</button> // rank 9: no variant
  }
  const deps = makeDeps({
    api: { entryFull: async () => SCROLL, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    fetchEligible: async () => ({ spells: { holder: 'scroll' } }),
    applyItemEffect: async () => ({ item: { name: 'X', stat_block: {} }, patches: [], applied: 'Wish' }),
    SlotPicker: SpellPicker,
  })
  render(<ItemComposeView treasure={{ ref: { game_id: 'equipment:scroll' } }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  await waitFor(() => assert.equal(refs.length, 1))
  const ref = refs.at(-1)
  assert.equal(ref.modifications[0].price_mode, 'set')
  assert.equal(ref.modifications[0].price_cp, null) // no rank-9 variant → no resolved price
  assert.equal(ref.price_cp, undefined) // set mode with no price → unpriced (a floor, not a mis-value)
})

test('a saved item with an effect it can no longer take stays as saved until the effect is removed (wmaa, pqny4)', async () => {
  const saved = []
  const STAFF = {
    name: 'Staff of Fire',
    stat_block: {
      variants: [
        { name: 'Staff of Fire', price: { value: 60, currency: 'gp' } },
        { name: 'Staff of Fire (Greater)', price: { value: 450, currency: 'gp' } },
      ],
    },
  }
  const ref = {
    base: { game_id: 'equipment:staff' },
    modifications: [{ effect_game_id: 'spell:wish', effect_name: 'Wish', grade: null, price_cp: 0, price_mode: 'add' }],
    json: { name: 'Grandpa Stick' },
    price_cp: 6000,
  }
  const deps = makeDeps({
    api: { entryFull: async () => STAFF, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    applyItemEffect: async () => {
      throw Object.assign(new Error('Apply failed: 409'), { status: 409, body: '{"error":"ineligible: only a scroll or wand takes a chosen spell"}' })
    },
    Card: ({ data, heading, onVariantChange }) => <button data-testid="card" onClick={() => onVariantChange?.(1)}>{heading || data.name}</button>,
  })
  render(<ItemComposeView treasure={{ ref, variant: 'Staff of Fire' }} onChange={(t) => saved.push(t)} deps={deps} />)
  assert.equal((await screen.findByTestId('refused-effects')).textContent, 'Wish doesn’t fit this item any more: only a scroll or wand takes a chosen spell.The item stays as you saved it. To change it, take Wish off first. That also clears its name. Take off Wish')
  assert.equal(screen.getByTestId('card').textContent, 'Grandpa Stick', 'the saved copy, not the plain item')
  assert.equal(screen.queryByTestId('customize-item'), null)
  fireEvent.click(screen.getByTestId('card'))
  assert.deepEqual(saved, [], 'nothing changes it, a version pick included')
  fireEvent.click(screen.getByText('Take off Wish'))
  assert.deepEqual(saved, [{ ref: { game_id: 'equipment:staff' }, variant: 'Staff of Fire' }])
  assert.equal(screen.queryByTestId('refused-effects'), null)
  assert.equal(screen.getByTestId('card').textContent, 'Staff of Fire')
  fireEvent.click(screen.getByTestId('card'))
  assert.equal(saved[1].variant, 'Staff of Fire (Greater)', 'and now it can change')
})

test('an item is shown, and can be changed, only once its saved effects are back on (wmaa)', async () => {
  let finish
  const ref = { base: { game_id: 'w' }, modifications: [{ effect_game_id: 'Rune:striking', effect_name: 'Striking', grade: 4 }], json: { name: 'Longsword' } }
  const deps = makeDeps({ applyItemEffect: () => new Promise((done) => (finish = done)) })
  render(<ItemComposeView treasure={{ ref }} onChange={() => {}} deps={deps} />)
  await waitFor(() => assert.ok(finish))
  assert.equal(document.body.textContent, 'Loading item…')
  await act(async () => finish({ item: { name: 'Striking Longsword', stat_block: {} }, patches: [], applied: 'Striking' }))
  assert.equal(screen.getByTestId('card').textContent, 'Striking Longsword')
  assert.ok(screen.getByTestId('customize-item'))
})

// A scroll whose first saved effect is refused and whose spell goes on.
function partlyRefusedScroll(savedRank) {
  const { deps } = scrollDeps()
  const apply = deps.applyItemEffect
  deps.applyItemEffect = async (args) => {
    if (args.effectGameId === 'm:gone') throw Object.assign(new Error('Apply failed: 409'), { status: 409, body: 'no' })
    return apply(args)
  }
  const line = composedScroll('rank 3', savedRank)
  line.ref.json.name = 'Grandpa Scroll'
  line.ref.modifications.unshift({ effect_game_id: 'm:gone', effect_name: 'Gone', grade: null, price_cp: 0, price_mode: 'add' })
  return { deps, line }
}

test('a scroll with a refused effect is not saved on opening or for another version, and keeps its spell and name once that is removed (wmaa, pqny4)', async () => {
  const lines = []
  const { deps, line } = partlyRefusedScroll(1)
  const view = (treasure) => <ItemComposeView treasure={treasure} onChange={(t) => lines.push(t)} deps={deps} />
  const { rerender } = render(view(line))
  assert.match((await screen.findByTestId('refused-effects')).textContent, /^Gone doesn’t fit this item any more: no\./)
  rerender(view({ ...line, variant: line.variant.replace('3', '1') }))
  await act(async () => {})
  assert.deepEqual(lines, [])
  fireEvent.click(screen.getByText('Take off Gone'))
  assert.deepEqual([lines[0].ref.json.name, lines[0].ref.modifications.map((m) => m.effect_name)], ['Grandpa Scroll', ['Mending']])
})

test('taking a refused effect off prices the spell at the version the line has now (pqny4)', async () => {
  const lines = []
  const { deps, line } = partlyRefusedScroll(3)
  line.ref.modifications[1].price_cp = 400
  render(<ItemComposeView treasure={line} onChange={(t) => lines.push(t)} deps={deps} />)
  fireEvent.click(await screen.findByText('Take off Gone'))
  assert.deepEqual([lines[0].ref.price_cp, lines[0].ref.modifications[0].price_cp], [3000, 3000])
})

test('an item changed from outside says nothing about refused effects until they are tried again (pqny4)', async () => {
  const { deps, line } = partlyRefusedScroll(3)
  const view = (treasure) => <ItemComposeView treasure={treasure} onChange={() => {}} deps={deps} />
  const { rerender } = render(view(line))
  await screen.findByTestId('refused-effects')
  let load
  deps.api.entryFull = () => new Promise((_, fail) => (load = fail))
  rerender(view({ ...line, ref: { ...line.ref, json: { ...line.ref.json, name: 'Changed' } } }))
  await waitFor(() => assert.ok(load))
  assert.equal(document.body.textContent, 'Loading item…')
})

test('Remove saves the item without its refused effects, which have a line each (wmaa)', async () => {
  const lines = []
  const { deps, line } = partlyRefusedScroll(3)
  line.ref.modifications.unshift({ ...line.ref.modifications[0], effect_name: 'Older' })
  render(<ItemComposeView treasure={line} onChange={(t) => lines.push(t)} deps={deps} />)
  const notice = await screen.findByTestId('refused-effects')
  assert.deepEqual([...notice.querySelectorAll('p')].map((p) => p.textContent), ['Older doesn’t fit this item any more: no.', 'Gone doesn’t fit this item any more: no.', 'The item stays as you saved it. To change it, take these effects off first. Take off these effects'])
  fireEvent.click(screen.getByText('Take off these effects'))
  assert.deepEqual([lines.length, lines[0].ref.json.name, lines[0].ref.modifications.map((m) => m.effect_name)], [1, 'Grandpa Scroll', ['Mending']])
  assert.equal(screen.queryByTestId('refused-effects'), null)
  cleanup()
  render(<ItemComposeView treasure={line} onChange={() => {}} disabled deps={deps} />)
  await screen.findByTestId('refused-effects')
  assert.equal(screen.queryByText('Take off these effects'), null, 'a read-only line can only show it')
})

test('a graded precious material, picked in the REAL ItemSlotPicker, adds to the base price by default (76bn, 7r9w)', async () => {
  const refs = []
  const applied = []
  const LONGSWORD = { name: 'Longsword', type: 'weapon', stat_block: { item_category: 'Weapons', bulk: { value: 1, text: '1' }, price: { value: 1, currency: 'gp' } } }
  const COLD_IRON = {
    game_id: 'm:cold',
    name: 'Cold Iron Weapon',
    precious: false,
    grade_prices: [
      { grade: 'standard', name: 'Cold Iron Weapon (Standard-Grade)', level: 7, price_cp: 88000, cp_per_bulk: 8800, per_bulk_text: '+88 gp per Bulk' },
      { grade: 'low', name: 'Cold Iron Weapon (Low-Grade)', level: 2, price_cp: 4000, cp_per_bulk: 400, per_bulk_text: '+4 gp per Bulk' },
    ],
  }
  const deps = makeDeps({
    api: { entryFull: async () => LONGSWORD, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    fetchEligible: async () => ({ item: { name: 'Longsword' }, materials: [COLD_IRON] }),
    applyItemEffect: async (args) => {
      applied.push(args)
      return { item: LONGSWORD, patches: [], applied: 'Cold Iron Weapon' }
    },
    SlotPicker: ItemSlotPicker, // the real picker: exercises its grade step click path
  })
  render(<ItemComposeView treasure={{ ref: { game_id: 'w:longsword' } }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  const toggle = await screen.findByTestId('grade-open')
  fireEvent.click(toggle)
  assert.equal(screen.getByRole('radio', { name: /Low/ }).checked, true) // defaults to the lowest level
  fireEvent.click(screen.getByRole('radio', { name: /Standard/ }))
  fireEvent.click(screen.getByTestId('apply-grade'))
  await waitFor(() => assert.equal(refs.length, 1))
  assert.equal(applied[0].grade, 'standard') // /apply prices the card for this grade
  const ref = refs.at(-1)
  assert.deepEqual([ref.modifications[0].grade, ref.modifications[0].price_mode], ['standard', 'add'])
  assert.equal(ref.price_cp, 96900) // 1 gp base + 880 + 88×max(1,1) = 969 gp (Devon: add by default)
  assert.equal(document.activeElement, screen.getByTestId('grade-open')) // focus back on the toggle
})

test('a material applied with the replace box set replaces the base price and re-applies that way (7r9w)', async () => {
  const refs = []
  const applied = []
  const LONGSWORD = { name: 'Longsword', type: 'weapon', stat_block: { item_category: 'Weapons', bulk: { value: 1 }, price: { value: 1, currency: 'gp' } } }
  const row = { grade: 'low', name: 'Cold Iron Buckler (Low-Grade)', level: 2, price_cp: 3000, form: 'buckler' }
  const Picker = ({ onApply }) => (
    <button data-testid="picker" onClick={() => onApply({ game_id: 'm:cold', name: 'Cold Iron' }, { grade: 'low', gradePrice: row, form: 'buckler', price: 'replace' })}>apply</button>
  )
  const deps = makeDeps({
    api: { entryFull: async () => LONGSWORD, applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    applyItemEffect: async (args) => {
      applied.push(args)
      return { item: LONGSWORD, patches: [], applied: 'Cold Iron' }
    },
    SlotPicker: Picker,
  })
  render(<ItemComposeView treasure={{ ref: { game_id: 'w:longsword' } }} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByTestId('picker'))
  await waitFor(() => assert.equal(refs.length, 1))
  assert.deepEqual([applied[0].grade, applied[0].form, applied[0].price], ['low', 'buckler', 'replace'])
  const ref = refs.at(-1)
  assert.deepEqual([ref.modifications[0].price_mode, ref.modifications[0].form], ['replace-base', 'buckler'])
  assert.equal(ref.price_cp, 3000) // the shield form's flat price replaces the 1 gp base
  cleanup()

  // Reload: the stored modification re-applies with the same form and price mode.
  applied.length = 0
  render(<ItemComposeView treasure={{ ref }} onChange={() => {}} deps={deps} />)
  await waitFor(() => assert.equal(applied.length, 1))
  assert.deepEqual([applied[0].form, applied[0].price], ['buckler', 'replace'])
})

test('ItemComposeView preserves per-modification price_cp across reload so the total stays composed (4den)', async () => {
  const refs = []
  const deps = makeDeps({
    api: { entryFull: async () => ({ name: 'Longsword', stat_block: { price: { value: 1, currency: 'gp' } } }), applyItemPost: async () => ({}), templatesGet: async () => ({}), suggestSpells: async () => [] },
    fetchEligible: async () => ({ runes: { fundamental: [{ game_id: 'Rune:striking', name: 'Striking', grades: [{ level: 2, price_cp: 6500 }] }], property: [] } }),
  })
  // Mount an ALREADY-composed item: a persisted modification carrying its price_cp. The
  // rebuild re-applies it (no eligibility fetch) and must carry price_cp back onto the stack.
  const treasure = {
    ref: {
      base: { game_id: 'Weapons:1' },
      modifications: [{ effect_game_id: 'Rune:striking', effect_name: 'Striking', grade: 2, price_cp: 6500 }],
      json: { name: 'Striking Longsword', stat_block: {} },
    },
  }
  render(<ItemComposeView treasure={treasure} onChange={(t) => refs.push(t.ref)} deps={deps} />)
  await screen.findByTestId('card')
  // Re-open customize and apply a second rune; the RELOADED first rune's price must still count.
  fireEvent.click(screen.getByTestId('customize-item'))
  await screen.findByTestId('picker')
  fireEvent.click(screen.getByText('apply'))
  await waitFor(() => assert.equal(refs.length, 1))
  // base 100 + reloaded striking 6500 + new striking 6500 = 13100 (a dropped reload price → undefined)
  assert.equal(refs.at(-1).price_cp, 13100)
})

// rfvm: a scroll of a higher rank holds its spell at that rank. The fake answers like the
// API: a rank below the spell's own is a 409, and no rank means the spell's own.
function scrollDeps({ spellRank = 1, apply } = {}) {
  const version = (rank, value) => ({ name: `rank ${rank}`, spell_rank: rank, price: { value, currency: 'gp' } })
  const SCROLL = { name: 'Magic Scroll', stat_block: { variants: [version(1, 4), version(2, 12), version(3, 30)] } }
  const ranks = []
  const answer = (rank = spellRank) => ({ item: { ...SCROLL, stat_block: { ...SCROLL.stat_block, spell_slots: { spell: { name: 'Mending', rank } } } }, patches: [], applied: 'Mending' })
  const base = makeDeps()
  return {
    ranks,
    answer,
    deps: makeDeps({
      api: { ...base.api, entryFull: async () => SCROLL },
      fetchEligible: async () => ({ spells: { holder: 'scroll' } }),
      applyItemEffect: async (args) => {
        ranks.push(args.rank)
        if (args.rank < spellRank) throw Object.assign(new Error('409'), { status: 409, body: 'too low' })
        return apply ? apply(args, answer) : answer(args.rank)
      },
      SlotPicker: ({ onApplySpell, onRemoveLast, onClearAll, onNameChange, loading }) => (
        <div data-testid="picker" data-loading={String(loading)}>
          <button onClick={() => onApplySpell({ game_id: 'spell:mending', name: 'Mending', level: spellRank })}>applySpell</button>
          <button onClick={onRemoveLast}>removeLast</button>
          <button onClick={onClearAll}>clearAll</button>
          <button onClick={() => onNameChange('Gift')}>rename</button>
        </div>
      ),
      Card: ({ data, onVariantChange }) => (
        <div>
          <span data-testid="card">{data.stat_block.spell_slots ? `rank ${data.stat_block.spell_slots.spell.rank}` : 'empty'}</span>
          {[0, 1, 2].map((i) => <button key={i} onClick={() => onVariantChange(i)}>{`version ${i + 1}`}</button>)}
        </div>
      ),
    }),
  }
}
const composedScroll = (variant, savedRank) => ({
  variant,
  ref: {
    base: { game_id: 'scroll' },
    modifications: [{ effect_game_id: 'spell:mending', effect_name: 'Mending', grade: null, price_cp: 400, price_mode: 'set' }],
    json: { name: 'Magic Scroll', stat_block: { spell_slots: { spell: { name: 'Mending', rank: savedRank } } } },
  },
})
// Holds the line like the editor does, so each write comes back as a prop.
function Line({ initial, lines, deps }) {
  const [t, setT] = useState(initial)
  return <ItemComposeView treasure={t} onChange={(n) => (lines.push(n), setT(n))} deps={deps} />
}
const cardSays = (text) => waitFor(() => assert.equal(screen.getByTestId('card').textContent, text))

test('choosing a higher-rank scroll holds the spell at that rank, saved with its price (rfvm)', async () => {
  const lines = []
  const { deps, ranks } = scrollDeps()
  render(<Line initial={{ ...composedScroll('rank 1'), qty: 2 }} lines={lines} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByText('version 3'))
  assert.deepEqual([lines[0].variant, lines[0].ref.price_cp], ['rank 3', 3000], 'the version and price save at once')
  await cardSays('rank 3')
  assert.deepEqual(ranks, [1, 3])
  const line = lines.at(-1)
  assert.deepEqual([line.variant, line.qty, line.ref.price_cp, line.ref.json.stat_block.spell_slots.spell.rank], ['rank 3', 2, 3000, 3])
})

test('a reopened scroll holds its spell at its version\'s rank, and saves it when the saved rank is another (rfvm)', async () => {
  const saved = async (treasure, disabled = false) => {
    const lines = []
    const { deps, ranks } = scrollDeps()
    render(<ItemComposeView treasure={treasure} onChange={(t) => lines.push(t)} disabled={disabled} deps={deps} />)
    await cardSays('rank 3')
    assert.deepEqual(ranks, [3])
    cleanup()
    return lines
  }
  const old = composedScroll('rank 3', 1)
  old.ref.json.name = 'Gift'
  const [line, ...more] = await saved({ ...old, qty: 2 })
  assert.deepEqual([more.length, line.qty, line.variant, line.ref.json.name, line.ref.json.stat_block.spell_slots.spell.rank, line.ref.price_cp], [0, 2, 'rank 3', 'Gift', 3, 3000])
  assert.deepEqual(await saved(old, true), [], 'a read-only line is never written')
  const lines = []
  render(<ItemComposeView treasure={old} onChange={(t) => lines.push(t)} deps={scrollDeps().deps} />)
  await cardSays('rank 3')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('rename'))
  assert.equal(lines.at(-1).ref.price_cp, 3000, 'the next edit keeps the new price')
  cleanup()
  assert.deepEqual(await saved(composedScroll('rank 3', 3)), [], 'nothing to write when it already matches')
})

test('a version below the spell\'s own rank keeps the spell at its own, with no error (rfvm)', async () => {
  const { deps, ranks } = scrollDeps({ spellRank: 3 })
  render(<Line initial={composedScroll('rank 1')} lines={[]} deps={deps} />)
  await cardSays('rank 3')
  assert.deepEqual(ranks, [1, undefined])
  fireEvent.click(screen.getByText('version 2'))
  await waitFor(() => assert.deepEqual(ranks, [1, undefined, 2, undefined]))
  await cardSays('rank 3')
  assert.equal(screen.queryByTestId('apply-error'), null)
})

test('a spell added to a scroll whose version is already chosen takes that rank and price (rfvm)', async () => {
  const lines = []
  const { deps, ranks } = scrollDeps()
  render(<Line initial={{ ref: { game_id: 'scroll' }, variant: 'rank 3' }} lines={lines} deps={deps} />)
  await cardSays('empty')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  await cardSays('rank 3')
  assert.deepEqual([ranks, lines.at(-1).ref.price_cp], [[3], 3000])
})

test('only the newest version pick lands, and a name typed meanwhile stays (rfvm)', async () => {
  const lines = []
  const waiting = {}
  const { deps, answer } = scrollDeps({ apply: ({ rank }) => (rank > 1 ? new Promise((done) => (waiting[rank] = () => done(answer(rank)))) : answer(rank)) })
  render(<Line initial={composedScroll('rank 1')} lines={lines} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByTestId('customize-item'))
  const picker = await screen.findByTestId('picker')
  fireEvent.click(screen.getByText('version 2'))
  fireEvent.click(screen.getByText('version 3'))
  assert.equal(picker.dataset.loading, 'true')
  fireEvent.click(screen.getByText('rename'))
  await act(async () => waiting[3]())
  await cardSays('rank 3')
  await act(async () => waiting[2]())
  await cardSays('rank 3')
  assert.equal(picker.dataset.loading, 'false')
  assert.deepEqual([lines.at(-1).variant, lines.at(-1).ref.json.name], ['rank 3', 'Gift'])
})

for (const removal of ['clearAll', 'removeLast']) {
  test(`a spell taken off (${removal}) while its new rank is on the way stays off (rfvm)`, async () => {
    const lines = []
    let finish
    const { deps, answer } = scrollDeps({ apply: ({ rank }) => (rank === 3 ? new Promise((done) => (finish = () => done(answer(3)))) : answer(rank)) })
    render(<Line initial={composedScroll('rank 1')} lines={lines} deps={deps} />)
    await cardSays('rank 1')
    fireEvent.click(screen.getByTestId('customize-item'))
    const picker = await screen.findByTestId('picker')
    fireEvent.click(screen.getByText('version 3'))
    fireEvent.click(screen.getByText(removal))
    await act(async () => finish())
    await cardSays('empty')
    assert.equal(picker.dataset.loading, 'false')
    assert.deepEqual(lines.at(-1).ref, { game_id: 'scroll' })
  })
}

test('a version picked while a spell is added still sets its rank and price (rfvm)', async () => {
  const held = (first) => {
    let finish
    const d = scrollDeps({ apply: ({ rank }, answer) => (rank === first ? new Promise((done) => (finish = () => done(answer(rank)))) : answer(rank)) })
    return { ...d, finish: () => act(async () => finish()) }
  }
  const settled = (lines) => {
    const { variant, ref } = lines.at(-1)
    assert.deepEqual([variant, ref.price_cp, ref.json.stat_block.spell_slots.spell.rank], ['rank 3', 3000, 3])
  }
  const adding = held(undefined)
  const added = []
  render(<Line initial={{ ref: { game_id: 'scroll' } }} lines={added} deps={adding.deps} />)
  await cardSays('empty')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  fireEvent.click(screen.getByText('rename'))
  await adding.finish()
  assert.equal(added.at(-1).ref.json.name, 'Gift')
  fireEvent.click(screen.getByText('clearAll'))
  await cardSays('empty')
  fireEvent.click(screen.getByText('applySpell'))
  fireEvent.click(screen.getByText('version 3'))
  await adding.finish()
  await cardSays('rank 3')
  settled(added)
})

test('a spell added under a version below its rank goes on at its own, at its own price (rfvm)', async () => {
  const lines = []
  const { deps, ranks } = scrollDeps({ spellRank: 3 })
  render(<Line initial={{ ref: { game_id: 'scroll' }, variant: 'rank 1' }} lines={lines} deps={deps} />)
  await cardSays('empty')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  await cardSays('rank 3')
  assert.deepEqual([ranks, lines.at(-1).ref.price_cp], [[undefined], 3000])
})

test('a new version of an item with no spell applies nothing again (rfvm)', async () => {
  const { deps, ranks } = scrollDeps()
  const rune = composedScroll('rank 1')
  rune.ref.modifications[0].price_mode = 'add'
  const lines = []
  render(<Line initial={rune} lines={lines} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByText('version 3'))
  await act(async () => {})
  assert.deepEqual([ranks, lines.length], [[undefined], 1])
})

test('a superseded re-apply that fails says nothing; the next pick clears an old error (rfvm)', async () => {
  let fail
  const { deps } = scrollDeps({ apply: ({ rank }, answer) => (rank === 2 ? new Promise((_, no) => (fail = () => no(new Error('offline')))) : answer(rank)) })
  render(<Line initial={composedScroll('rank 1')} lines={[]} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByText('version 2'))
  const superseded = fail
  fireEvent.click(screen.getByText('version 3'))
  await act(async () => superseded())
  await cardSays('rank 3')
  assert.equal(screen.queryByTestId('apply-error'), null)
  fireEvent.click(screen.getByText('version 2'))
  await act(async () => fail())
  assert.ok(await screen.findByTestId('apply-error'))
  fireEvent.click(screen.getByText('version 3')) // the version the spell still has: nothing to apply again
  await cardSays('rank 3')
  assert.equal(screen.queryByTestId('apply-error'), null)
})

test('another item picked while a new rank is on the way is not overwritten (rfvm)', async () => {
  const lines = []
  let finish
  const { deps } = scrollDeps({ apply: ({ rank }, answer) => (rank === 3 ? new Promise((done) => (finish = () => done(answer(3)))) : answer(rank)) })
  const onChange = (t) => lines.push(t)
  const { rerender } = render(<ItemComposeView treasure={composedScroll('rank 1')} onChange={onChange} deps={deps} />)
  await cardSays('rank 1')
  rerender(<ItemComposeView treasure={composedScroll('rank 3')} onChange={onChange} deps={deps} />)
  await waitFor(() => assert.ok(finish))
  rerender(<ItemComposeView treasure={{ ref: { game_id: 'other' } }} onChange={onChange} deps={deps} />)
  await act(async () => finish())
  await cardSays('empty')
  assert.deepEqual(lines, [])
})

test('a failed re-apply says so and keeps the version, price and spell (rfvm)', async () => {
  const lines = []
  const { deps, answer } = scrollDeps({ apply: ({ rank }) => { if (rank === 3) throw new Error('offline'); return answer(rank) } })
  render(<Line initial={composedScroll('rank 1')} lines={lines} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByText('version 3'))
  assert.match((await screen.findByTestId('apply-error')).textContent, /Couldn't change the spell's rank.*offline/)
  await cardSays('rank 1')
  assert.deepEqual([lines.length, lines[0].variant, lines[0].ref.price_cp, lines[0].ref.modifications.length], [1, 'rank 3', 3000, 1])
})

test('a read-only line shown at another version applies and writes nothing (rfvm)', async () => {
  const lines = []
  const { deps, ranks } = scrollDeps()
  const view = (variant) => <ItemComposeView treasure={composedScroll(variant)} onChange={(t) => lines.push(t)} disabled deps={deps} />
  const { rerender } = render(view('rank 1'))
  await cardSays('rank 1')
  rerender(view('rank 3'))
  await act(async () => {})
  assert.deepEqual([ranks, lines], [[1], []])
})

test('a version picked while another effect is being added waits for it, and both stay (rfvm)', async () => {
  const lines = []
  let finish
  const { deps, ranks } = scrollDeps({ apply: ({ rank }, answer) => (rank === undefined ? new Promise((done) => (finish = () => done(answer()))) : answer(rank)) })
  render(<Line initial={composedScroll('rank 1')} lines={lines} deps={deps} />)
  await cardSays('rank 1')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  fireEvent.click(screen.getByText('version 3'))
  await act(async () => {})
  assert.deepEqual(ranks, [1, undefined])
  await act(async () => finish())
  await cardSays('rank 3')
  assert.deepEqual([ranks, lines.at(-1).ref.modifications.length, lines.at(-1).ref.price_cp], [[1, undefined, 3, 3], 2, 3000])
})

for (const removal of ['clearAll', 'removeLast']) {
  test(`taking the spell off (${removal}) clears the error about its rank (rfvm)`, async () => {
    const { deps } = scrollDeps({ apply: ({ rank }, answer) => { if (rank === 3) throw new Error('offline'); return answer(rank) } })
    render(<Line initial={composedScroll('rank 1')} lines={[]} deps={deps} />)
    await cardSays('rank 1')
    fireEvent.click(screen.getByTestId('customize-item'))
    await screen.findByTestId('picker')
    fireEvent.click(screen.getByText('version 3'))
    await screen.findByTestId('apply-error')
    fireEvent.click(screen.getByText(removal))
    assert.equal(screen.queryByTestId('apply-error'), null)
  })
}

test('an effect still being added when the view closes (room left, equipment hidden) is saved (rfvm)', async () => {
  const lines = []
  let finish
  const { deps, answer } = scrollDeps({ apply: () => new Promise((done) => (finish = () => done(answer()))) })
  const { unmount } = render(<ItemComposeView treasure={{ ref: { game_id: 'scroll' } }} onChange={(t) => lines.push(t)} deps={deps} />)
  await cardSays('empty')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  unmount()
  await act(async () => finish())
  assert.equal(lines.at(-1)?.ref.modifications.length, 1)
})

test('an effect still being added when the item is changed from outside says so, and that change stays (cs7c)', async () => {
  const lines = []
  const waiting = []
  const { deps } = scrollDeps({ apply: (args, ans) => new Promise((done) => waiting.push(() => done(ans(args.rank)))) })
  const view = (t) => <ItemComposeView treasure={t} onChange={(x) => lines.push(x)} deps={deps} />
  const { rerender } = render(view({ ref: { game_id: 'scroll' } }))
  await cardSays('empty')
  fireEvent.click(screen.getByTestId('customize-item'))
  fireEvent.click(await screen.findByText('applySpell'))
  rerender(view(composedScroll('', 1))) // loads again, applying its spell
  await waitFor(() => assert.equal(waiting.length, 2))
  await act(async () => waiting[0]()) // this view's own spell, made without it
  await act(async () => waiting[1]())
  await cardSays('rank 1')
  assert.match(screen.getByTestId('apply-error').textContent, /^Could not add Mending: the item changed meanwhile/)
  assert.deepEqual(lines, [])
})
