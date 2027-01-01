import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { renderHook, cleanup, waitFor, act } from '@testing-library/react'
import { useEncounterBudget } from './useEncounterBudget.js'
import { pfsrd2 } from './api/pfsrd2.js'

afterEach(() => cleanup())

// An encounter with no monsters/treasure references no entries, so useEntries fires
// zero fetches — the hook resolves synchronously and we can assert its derivations
// without a network. Awards advance the party's XP (awardXp/totalXp) but leave the
// combat XP and difficulty band untouched.
test('useEncounterBudget exposes awardXp + totalXp; combat xp/threat ignore awards', () => {
  const enc = { monsters: [], treasure: [], currency: {}, xp_awards: [{ amount: 30 }, { amount: 15 }] }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))

  assert.equal(result.current.xp, 0) // no creatures → 0 combat XP
  assert.equal(result.current.awardXp, 45) // 30 + 15 non-combat
  assert.equal(result.current.totalXp, 45) // combat + awards
  assert.equal(result.current.threat, 'trivial') // 0 combat XP → Trivial; awards don't shift it
  assert.equal(result.current.roomType, 'combat') // default when unset
})

test('useEncounterBudget folds hazards into the budget (unknown until the entry loads)', () => {
  // A hazard ref fires a fetch that won't resolve synchronously, so its entry is
  // null and the hazard flows into the COMBINED unknown via the hazard-XP fold —
  // proving hazards are wired into the hook's xp/unknown, not just hazardXp alone.
  const enc = { monsters: [], hazards: [{ ref: { game_id: 'Hazards:1' }, count: 1 }], treasure: [], currency: {} }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
  assert.equal(result.current.unknownCount, 1)
})

test('useEncounterBudget folds afflictions into the budget (unknown until the entry loads)', () => {
  // Same wiring proof as hazards: an affliction ref fires a fetch that won't resolve
  // synchronously, so its entry is null and it flows into the COMBINED unknown via the
  // affliction-XP fold — proving afflictions are wired into the hook, not afflictionXp alone.
  const enc = { monsters: [], afflictions: [{ ref: { game_id: 'Diseases:1' }, count: 1 }], treasure: [], currency: {} }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
  assert.equal(result.current.unknownCount, 1)
})

test('useEncounterBudget surfaces a non-combat room_type', () => {
  const enc = { monsters: [], treasure: [], currency: {}, room_type: 'knowledge' }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
  assert.equal(result.current.roomType, 'knowledge')
})

test('useEncounterBudget: awardXp is 0 (and totalXp == xp) when there are no awards', () => {
  const enc = { monsters: [], treasure: [], currency: {} }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
  assert.equal(result.current.awardXp, 0)
  assert.equal(result.current.totalXp, result.current.xp)
})

test('kjiv: noXpRows counts monster, hazard and affliction rows left out of XP', () => {
  const enc = {
    monsters: [{ ref: { game_id: 'Monsters:1' }, count: 1, no_xp: true }, { ref: { game_id: 'Monsters:2' }, count: 1 }],
    hazards: [{ ref: { game_id: 'Hazards:1' }, count: 1, no_xp: true }],
    afflictions: [{ ref: { game_id: 'Diseases:1' }, count: 1, no_xp: true }],
    treasure: [],
    currency: {},
  }
  const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
  assert.equal(result.current.noXpRows, 3)
  assert.equal(result.current.unknownCount, 1) // the No XP rows aren't unknown either
})

test('3qik: the threat is a minimum only once the entries have loaded', async () => {
  const real = pfsrd2.entryFull
  pfsrd2.entryFull = async () => ({ hazard: { level: 5 } })
  try {
    const content = [
      { id: 'm', type: 'monster', monster: { ref: { json: { stat_block: { creature_type: { level: 6 } } } }, count: 1 } },
      { id: 'h', type: 'hazard', monster: { ref: { game_id: 'bare' }, count: 2 } },
    ]
    const solved = { content: [...content, { id: 'r', type: 'resolution', resolution: { replaces_combat_xp: true } }], resolutions: ['r'] }
    const { result, rerender } = renderHook(({ enc }) => useEncounterBudget(enc, 5, 4), { initialProps: { enc: { content } } })
    const seen = () => [result.current.threat, result.current.threatMin, result.current.unrated, result.current.totalUnrated]
    assert.deepEqual(seen(), ['low', false, 0, 0]) // loading
    await waitFor(() => assert.deepEqual(seen(), ['low', true, 2, 2]))
    rerender({ enc: solved })
    assert.deepEqual(seen(), ['low', true, 2, 0])
  } finally {
    pfsrd2.entryFull = real
  }
})

test("h9kj: a table's creature is fetched for its row and leaves the budget alone, even when it fails", async () => {
  const real = pfsrd2.entryFull
  const warn = console.warn
  console.warn = () => {}
  let down = true
  let gobFails
  const asked = []
  pfsrd2.entryFull = async (g) => {
    asked.push(g)
    if (down && g === 'gob') await new Promise((_, no) => (gobFails = () => no(new Error('down'))))
    if (down) throw new Error('down')
    return { name: g, stat_block: { creature_type: { level: 5 } } }
  }
  try {
    const row = (game_id) => ({ min: 1, max: 1, text: '', monster: { ref: { game_id }, count: 1 } })
    const enc = {
      content: [
        { id: 'm', type: 'monster', monster: { ref: { game_id: 'orc' }, count: 1 } },
        { id: 't', type: 'table', table: { rows: [row('gob'), row('orc'), { min: 2, max: 2, text: 'Wind' }] } },
        { id: 'new', type: 'table' },
      ],
    }
    const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
    const budget = () => [result.current.xp, result.current.unknownCount, result.current.failedCount]
    await waitFor(() => assert.equal(result.current.failedOf('orc'), true))
    assert.equal(result.current.loading, false, 'gob is still loading')
    gobFails()
    await waitFor(() => assert.equal(result.current.failedOf('gob'), true))
    assert.deepEqual(budget(), [0, 1, 1])
    assert.deepEqual(asked, ['gob', 'orc'])
    down = false
    act(() => result.current.onRetry())
    await waitFor(() => assert.equal(result.current.entryOf('gob')?.name, 'gob'))
    assert.equal(result.current.failedOf('gob'), false)
    await waitFor(() => assert.equal(result.current.entryOf('orc')?.name, 'orc'))
    assert.deepEqual(budget(), [40, 0, 0])
  } finally {
    pfsrd2.entryFull = real
    console.warn = warn
  }
})

test("pugtw: a table's item is fetched for its name and counts towards no treasure", async () => {
  const real = pfsrd2.entryFull
  const asked = []
  pfsrd2.entryFull = async (g) => (asked.push(g), { name: g, stat_block: { price: { value: 50, currency: 'gp' } } })
  try {
    const enc = { content: [{ id: 't', type: 'table', table: { rows: [{ min: 1, max: 1, treasure: { ref: { game_id: 'pugtw-potion' }, qty: 1 } }] } }] }
    const { result } = renderHook(() => useEncounterBudget(enc, 5, 4))
    await waitFor(() => assert.equal(result.current.entryOf('pugtw-potion')?.name, 'pugtw-potion'))
    assert.deepEqual(asked, ['pugtw-potion'])
    assert.equal(result.current.cp, 0)
    assert.equal(result.current.unpricedCount, 0)
  } finally {
    pfsrd2.entryFull = real
  }
})

test('ieyli: what a run rolls on a table counts while the roll is there, and a missing one leaves the total incomplete', async () => {
  const real = pfsrd2.entryFull
  pfsrd2.entryFull = async (id) => {
    if (id === 'ieyli-gone') throw Object.assign(new Error('no'), { status: 404 })
    return id === 'ieyli-gem' ? { stat_block: { price: { value: 10, currency: 'gp' } } } : { stat_block: { creature_type: { level: 5 } } }
  }
  try {
    const row = (n, more) => ({ min: n, max: n, ...more })
    const table = { rows: [row(1, { monster: { ref: { game_id: 'ieyli-ogre' }, count: 2 } }), row(2, { treasure: { ref: { game_id: 'ieyli-gem' }, qty: 1 } }), row(3, { monster: { ref: { game_id: 'ieyli-gone' }, count: 1 } })] }
    const enc = (...values) => ({ content: [{ id: 't', type: 'table', table }], rolled: { t: values.map((value) => ({ id: `r${value}`, value })) } })
    const { result, rerender } = renderHook(({ e }) => useEncounterBudget(e, 5, 4), { initialProps: { e: enc() } })
    const totals = () => { const { xp, totalXp, cp, threat, unknownCount } = result.current; return [xp, totalXp, cp, threat, unknownCount] }
    const none = [0, 0, 0, 'trivial', 0]
    await waitFor(() => assert.ok(result.current.entryOf('ieyli-gem')))
    assert.deepEqual(totals(), none) // as in a module
    rerender({ e: enc(1, 2) })
    await waitFor(() => assert.deepEqual(totals(), [80, 80, 1000, 'moderate', 0]))
    rerender({ e: enc(1, 2, 3) })
    await waitFor(() => assert.equal(result.current.failedCount, 1))
    assert.deepEqual(totals(), [80, 80, 1000, 'moderate', 1])
    rerender({ e: enc() })
    await waitFor(() => assert.deepEqual(totals(), none))
  } finally {
    pfsrd2.entryFull = real
  }
})
