import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canonicalStatus,
  usesRoomTools,
  statusRollup,
  isDone,
  keyed,
  withKey,
  stripKey,
  emptyMonster,
  emptyHazard,
  emptyAffliction,
  emptyTreasure,
  toEncounterInput,
  roomNeighbours,
  encounterBlocks,
  reindexEditingAfterRemove,
  migrateChallenges,
  migrateContent,
  emptyContentItem,
  contentCurrency,
  emptyChallenge,
  challengeMonsters,
  challengeHazards,
  challengeAfflictions,
  challengeSkillChecks,
  challengesInput,
  reorderById,
  CHALLENGE_TYPES,
  hasRef,
  gameIdOf,
  buildInput,
  customTreasureRef,
  isCustomTreasure,
  hasTreasureContent,
  gpToCp,
  cpToGp,
  emptyPool,
  treasureLineInput,
  emptyAward,
  awardInput,
  emptyReward,
  rewardInput,
  isCombatRoom,
  emptySkillCheck,
  skillCheckInput,
  skillCheckLabel,
  loadoutItemInput,
  monsterInput,
  monsterTitle,
  creatureName,
  emptyExit,
  exitInput,
  incomingLinks,
  clearSaveErrorOnSave,
  emptyPrecondition,
  preconditionInput,
  gatedBy,
} from './model.js'

// d886 preconditions: blank rows persist (like exits); the badge lists linked, live ones.
test('preconditions: keyed, serialized (blank kept, note trimmed), and badge resolution', () => {
  const enc = keyed({ name: 'A25', preconditions: [{ after_encounter_id: 'a11', note: ' after A11 is destroyed ' }, {}], repeats: ' once per night ' })
  assert.ok(enc.preconditions.every((p) => p._key))
  const input = toEncounterInput(enc)
  assert.deepEqual(input.preconditions, [{ after_encounter_id: 'a11', note: 'after A11 is destroyed' }, { after_encounter_id: '', note: '' }])
  assert.equal(input.repeats, 'once per night')
  assert.deepEqual(toEncounterInput(keyed({ name: 'x' })).preconditions, [])
  assert.deepEqual(stripKey(emptyPrecondition()), { after_encounter_id: '', note: '' })
  assert.deepEqual(preconditionInput({ _key: 'k', after_encounter_id: 'a1' }), { after_encounter_id: 'a1', note: '' })

  const siblings = [{ id: 'a11', name: 'A11' }, { id: 'd9', name: 'D9' }]
  const pre = [{ after_encounter_id: 'a11', note: 'haunt defeated' }, { after_encounter_id: '' }, { after_encounter_id: 'gone' }, { after_encounter_id: 'a11' }, { after_encounter_id: 'd9' }]
  assert.deepEqual(gatedBy(pre, siblings), [
    { id: 'a11', name: 'A11', note: 'haunt defeated' },
    { id: 'd9', name: 'D9', note: '' },
  ])
  assert.deepEqual(gatedBy(undefined, siblings), [])
})

test('keyed migrates legacy monsters into content (with ids) and keys treasure lines', () => {
  const out = keyed({
    name: 'x',
    monsters: [{ ref: { game_id: 'g' }, count: 1 }, { ref: { game_id: 'h' }, count: 2 }],
    treasure: [{ ref: { game_id: 't' }, qty: 1 }],
  })
  assert.equal(out.name, 'x')
  const monsters = out.content.filter((c) => c.type === 'monster')
  assert.equal(monsters.length, 2)
  assert.ok(monsters.every((c) => typeof c.id === 'string' && c.id.length > 0))
  assert.equal(monsters[0].monster.ref.game_id, 'g')
  const treasure = out.content.filter((c) => c.type === 'treasure')
  assert.ok(treasure.every((c) => typeof c.treasure._key === 'string' && c.treasure._key.length > 0))
  const ids = out.content.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length) // distinct ids
})

test('keyed tolerates missing arrays: content defaults to []', () => {
  const out = keyed({ name: 'x' })
  assert.deepEqual(out.content, [])
})

test('hazards migrate into content; toEncounterInput keeps every row incl. the still-empty one', () => {
  const enc = keyed({
    name: 'x',
    hazards: [{ ref: { game_id: 'Hazards:1' }, count: 2 }, emptyHazard()],
  })
  assert.ok(enc.content.filter((c) => c.type === 'hazard').length >= 1)
  const input = toEncounterInput(enc)
  const hazards = input.content.filter((c) => c.type === 'hazard')
  assert.equal(hazards.length, 2) // in-progress work is never dropped — the empty row persists
  assert.equal(hazards[0].monster.ref.game_id, 'Hazards:1')
  assert.equal(hazards[1].monster.ref.game_id, '') // still-empty placeholder kept
  assert.ok(!('_key' in hazards[0].monster))
})

test('emptyHazard is a ref-less count-1 row (no elite/weak adjustment)', () => {
  const h = emptyHazard()
  assert.equal(h.ref.game_id, '')
  assert.equal(h.count, 1)
  assert.ok(!('adjustment' in h)) // a hazard has no elite/weak
})

test('afflictions migrate into content; toEncounterInput keeps the empty one too', () => {
  const enc = keyed({
    name: 'x',
    afflictions: [{ ref: { game_id: 'Diseases:1' }, count: 1 }, emptyAffliction()],
  })
  const input = toEncounterInput(enc)
  const affl = input.content.filter((c) => c.type === 'affliction')
  assert.equal(affl.length, 2) // ref-less empty persists (in-progress work)
  assert.equal(affl[0].monster.ref.game_id, 'Diseases:1')
  assert.equal(affl[1].monster.ref.game_id, '')
})

test('stripKey(withKey(x)) removes only _key and preserves the rest incl. nested ref', () => {
  const line = { ref: { game_id: 'g' }, count: 3, adjustment: 'elite', nickname: 'boss' }
  const roundTripped = stripKey(withKey(line))
  assert.deepEqual(roundTripped, line) // _key added then stripped; nothing else changed
  assert.equal(roundTripped._key, undefined)
})

test('emptyMonster/emptyTreasure carry a _key that strips cleanly', () => {
  assert.ok(emptyMonster()._key)
  assert.ok(emptyTreasure()._key)
  assert.equal(stripKey(emptyMonster())._key, undefined)
  assert.equal(stripKey(emptyMonster()).ref.game_id, '')
})

test('toEncounterInput echoes every field for a full PUT, strips _key, keeps chapter_id', () => {
  const enc = keyed({
    id: 'e1',
    name: 'Ambush',
    chapter_id: 'ch-1',
    description: '# Scene',
    notes: 'gm note',
    status: 'draft',
    currency: { gp: 5 },
    monsters: [{ ref: { game_id: 'Monsters:1' }, count: 2, adjustment: 'none' }],
    treasure: [{ ref: { game_id: 'Weapons:1' }, qty: 1 }],
  })
  const input = toEncounterInput(enc)
  assert.equal(input.name, 'Ambush')
  assert.equal(input.chapter_id, 'ch-1')
  assert.equal(input.description, '') // legacy description cleared (folded into content)
  assert.equal(input.notes, 'gm note')
  assert.equal(input.status, 'draft')
  // description → a markdown content item; monster / treasure / coin all present, _key-stripped
  const md = input.content.find((c) => c.type === 'markdown')
  assert.deepEqual(md.markdown, { title: '', body: '# Scene' })
  const monster = input.content.find((c) => c.type === 'monster')
  assert.ok(monster && !('_key' in monster.monster))
  assert.equal(monster.monster.ref.game_id, 'Monsters:1')
  const treasure = input.content.find((c) => c.type === 'treasure')
  assert.ok(treasure && !('_key' in treasure.treasure))
  const coin = input.content.find((c) => c.type === 'coin')
  assert.deepEqual(coin.coin, { gp: 5 })
})

test('encounterBlocks: text_blocks is authoritative; a legacy description surfaces as one untitled block', () => {
  assert.deepEqual(encounterBlocks({ text_blocks: [{ title: 'Tactics', body: 'x' }], description: 'ignored' }), [
    { title: 'Tactics', body: 'x' },
  ])
  assert.deepEqual(encounterBlocks({ description: '# Scene' }), [{ title: '', body: '# Scene' }])
  assert.deepEqual(encounterBlocks({}), [])
  assert.deepEqual(encounterBlocks({ text_blocks: [] }), []) // empty list → no legacy fallback needed
})

test('reindexEditingAfterRemove: keeps lower indices, drops the removed, decrements higher', () => {
  // Blocks [0,1,2,3] with 1 and 3 in edit mode; removing block 1 → blocks become the old
  // [0,2,3]; the edit-mode set must now be {2 (was 3)} — old 1 dropped, old 3 → 2.
  assert.deepEqual([...reindexEditingAfterRemove(new Set([1, 3]), 1)].sort(), [2])
  // Removing a block below the edited ones shifts them all down by one.
  assert.deepEqual([...reindexEditingAfterRemove(new Set([2, 3]), 0)].sort(), [1, 2])
  // Removing a block above the edited ones leaves them untouched.
  assert.deepEqual([...reindexEditingAfterRemove(new Set([0, 1]), 2)].sort(), [0, 1])
  assert.deepEqual([...reindexEditingAfterRemove(new Set(), 0)], [])
})

test('toEncounterInput folds text_blocks into content markdown items (trimmed titles, empties kept)', () => {
  const input = toEncounterInput(
    keyed({
      name: 'A2',
      text_blocks: [
        { title: '  Read-aloud  ', body: 'The bridge sags.' },
        { title: '', body: '' }, // still-empty block → kept (a just-added text box)
        { title: 'Tactics', body: '' }, // title-only → kept
      ],
      description: 'stale', // superseded by text_blocks → must not leak
    }),
  )
  const text = input.content.filter((c) => c.type === 'markdown' || c.type === 'box_text')
  assert.deepEqual(text.map((c) => c.type), ['box_text', 'markdown', 'markdown']) // 0pjt: read-aloud → box text
  const md = text.map((c) => c.markdown)
  assert.deepEqual(md, [
    { title: 'Read-aloud', body: 'The bridge sags.' },
    { title: '', body: '' },
    { title: 'Tactics', body: '' },
  ])
  assert.equal(input.description, '') // never re-sent once blocks exist
})

test('migrateChallenges: uses `challenges` when present (ids filled), else legacy arrays in section order', () => {
  // Present → passthrough, filling any missing id.
  const present = migrateChallenges({ challenges: [{ type: 'markdown', markdown: { body: 'x' } }, { id: 'k', type: 'skill_check', skill_check: {} }] })
  assert.equal(present.length, 2)
  assert.ok(present[0].id) // minted
  assert.equal(present[1].id, 'k') // kept
  // Absent → build from legacy arrays: monsters, hazards, afflictions, skill_checks, then markdown.
  const migrated = migrateChallenges({
    monsters: [{ ref: { game_id: 'M:1' }, count: 1 }],
    hazards: [{ ref: { game_id: 'H:1' }, count: 1 }],
    afflictions: [{ ref: { game_id: 'A:1' }, count: 1 }],
    skill_checks: [{ skill: 'Perception', dc: 12 }],
    challenge_blocks: [{ title: 'Tactics', body: 'They lurk.' }],
  })
  assert.deepEqual(migrated.map((c) => c.type), ['monster', 'hazard', 'affliction', 'skill_check', 'markdown'])
  assert.ok(migrated.every((c) => c.id))
  assert.equal(migrated[4].markdown.title, 'Tactics')
})

test('emptyChallenge builds a typed, id-bearing item with the right empty payload', () => {
  for (const t of ['monster', 'hazard', 'affliction']) {
    const c = emptyChallenge(t)
    assert.equal(c.type, t)
    assert.ok(c.id)
    assert.equal(c.monster.ref.game_id, '')
    assert.equal(c.monster.count, 1)
  }
  assert.deepEqual(emptyChallenge('skill_check').skill_check, { skill: '', dc: 0, description: '' })
  assert.deepEqual(emptyChallenge('markdown').markdown, { title: '', body: '' })
  assert.deepEqual(CHALLENGE_TYPES, ['monster', 'hazard', 'affliction', 'skill_check', 'markdown'])
})

test('challenge selectors filter the unified list by type; fall back to legacy arrays when un-migrated', () => {
  const enc = {
    challenges: [
      { id: '1', type: 'monster', monster: { ref: { game_id: 'M:1' }, count: 2 } },
      { id: '2', type: 'hazard', monster: { ref: { game_id: 'H:1' }, count: 1 } },
      { id: '3', type: 'skill_check', skill_check: { skill: 'Perception', dc: 12 } },
      { id: '4', type: 'markdown', markdown: { body: 'x' } },
    ],
  }
  assert.deepEqual(challengeMonsters(enc), [{ ref: { game_id: 'M:1' }, count: 2 }])
  assert.deepEqual(challengeHazards(enc), [{ ref: { game_id: 'H:1' }, count: 1 }])
  assert.deepEqual(challengeAfflictions(enc), []) // none of this type
  assert.deepEqual(challengeSkillChecks(enc), [{ skill: 'Perception', dc: 12 }])
  // affliction fallback to the legacy array when un-migrated
  assert.deepEqual(challengeAfflictions({ afflictions: [{ ref: { game_id: 'D:1' }, count: 1 }] }), [{ ref: { game_id: 'D:1' }, count: 1 }])
  // No `challenges` → fall back to the legacy array (a raw rollup sibling).
  assert.deepEqual(challengeMonsters({ monsters: [{ ref: { game_id: 'L:1' }, count: 1 }] }), [{ ref: { game_id: 'L:1' }, count: 1 }])
})

test('challengesInput drops incomplete items and cleans each payload by type', () => {
  const enc = {
    challenges: [
      { id: '1', type: 'monster', monster: { _key: 'k', ref: { game_id: 'M:1' }, count: 2, adjustment: 'elite' } },
      { id: '2', type: 'monster', monster: { ref: { game_id: '' }, count: 1 } }, // no ref → dropped
      { id: '3', type: 'skill_check', skill_check: { skill: '  Nature ', dc: '15', description: 'd' } },
      { id: '4', type: 'skill_check', skill_check: { skill: '', dc: 10 } }, // no skill → dropped
      { id: '5', type: 'markdown', markdown: { title: '  Tactics  ', body: 'lurk' } },
      { id: '6', type: 'markdown', markdown: { title: '', body: '' } }, // empty → dropped
    ],
  }
  const out = challengesInput(enc)
  assert.deepEqual(out.map((c) => [c.id, c.type]), [['1', 'monster'], ['3', 'skill_check'], ['5', 'markdown']])
  assert.ok(!('_key' in out[0].monster)) // cleaned
  assert.equal(out[0].monster.adjustment, 'elite')
  assert.deepEqual(out[1].skill_check, { skill: 'Nature', dc: 15, description: 'd' })
  assert.deepEqual(out[2].markdown, { title: 'Tactics', body: 'lurk' })
})

test('reorderById moves an item to another item’s slot; unknown ids / no-op return the list', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(reorderById(list, 'a', 'c').map((x) => x.id), ['b', 'c', 'a'])
  assert.deepEqual(reorderById(list, 'c', 'a').map((x) => x.id), ['c', 'a', 'b'])
  assert.equal(reorderById(list, 'a', 'a'), list) // no-op
  assert.equal(reorderById(list, 'a', 'z'), list) // unknown target
})

test('gameIdOf resolves a line to its game_id — direct, or a templated ref base', () => {
  assert.equal(gameIdOf({ ref: { game_id: 'Monsters:1' } }), 'Monsters:1')
  assert.equal(gameIdOf({ ref: { base: { game_id: 'Weapons:5' } } }), 'Weapons:5') // derived/templated
  assert.equal(gameIdOf({ ref: { game_id: 'Weapons:5', base: { game_id: 'other' } } }), 'Weapons:5') // direct wins
  assert.equal(gameIdOf({ ref: { game_id: '' } }), '') // freshly added, unfilled
  assert.equal(gameIdOf({ ref: {} }), '')
  assert.equal(gameIdOf({}), '')
  assert.equal(gameIdOf(undefined), '')
})

test('hasRef is true only when a line resolves to a game_id (direct or templated base)', () => {
  // hasRef is defined in terms of gameIdOf so persistence and rendering can't drift.
  assert.equal(hasRef({ ref: { game_id: 'Monsters:1' } }), true)
  assert.equal(hasRef({ ref: { base: { game_id: 'Monsters:1' } } }), true) // templated
  assert.equal(hasRef({ ref: { game_id: '' } }), false) // freshly added, unfilled
  assert.equal(hasRef({ ref: {} }), false)
  assert.equal(hasRef({}), false)
  assert.equal(hasRef(undefined), false)
})

test('toEncounterInput keeps half-filled rows (autosave must never lose in-progress work)', () => {
  // A GM clicks "+ monster"/"+ treasure" then autosave fires before they pick — the
  // empty rows must PERSIST (the API accepts them; completeness is a draft→done gate).
  const enc = keyed({
    name: 'WIP',
    monsters: [
      { ref: { game_id: 'Monsters:1' }, count: 1 },
      emptyMonster(), // unfilled — kept
    ],
    treasure: [
      emptyTreasure(), // unfilled — kept
      { ref: { game_id: 'Weapons:1' }, qty: 1 },
    ],
  })
  const input = toEncounterInput(enc)
  const monsters = input.content.filter((c) => c.type === 'monster')
  assert.equal(monsters.length, 2)
  assert.equal(monsters[0].monster.ref.game_id, 'Monsters:1')
  assert.equal(monsters[1].monster.ref.game_id, '') // placeholder persists
  const treasure = input.content.filter((c) => c.type === 'treasure')
  assert.equal(treasure.length, 2)
  assert.equal(treasure[1].treasure.ref.game_id, 'Weapons:1')
})

test('custom treasure: ref/detector/content helpers', () => {
  const ref = customTreasureRef('peridot bead', 200) // 2 gp
  assert.deepEqual(ref, { json: { name: 'peridot bead', value_cp: 200 } })
  assert.equal(isCustomTreasure({ ref }), true)
  assert.equal(isCustomTreasure({ ref: { game_id: 'Weapons:1' } }), false) // catalog
  assert.equal(isCustomTreasure({ ref: { base: { game_id: 'W:1' }, json: {} } }), false) // derived, not custom
  assert.equal(isCustomTreasure({ ref: { game_id: '' } }), false) // unfilled
  // gameIdOf/hasRef stay false for a custom line, but hasTreasureContent keeps it.
  assert.equal(gameIdOf({ ref }), '')
  assert.equal(hasRef({ ref }), false)
  assert.equal(hasTreasureContent({ ref }), true)
  assert.equal(hasTreasureContent({ ref: { game_id: 'Weapons:1' } }), true) // catalog
  assert.equal(hasTreasureContent({ ref: { game_id: '' } }), false) // unfilled → dropped
})

test('keyed migrates treasure to positional content: a named/gated pool → a header + its loot; default loot is headerless', () => {
  const out = keyed({
    name: 'x',
    treasure_pools: [
      { id: 'def', name: '' }, // the bare default pool → no header
      { id: 'altar', name: 'Altar', gate: { skill: 'Perception', dc: 18 } },
    ],
    treasure: [
      { ref: { game_id: 't1' }, qty: 1, pool_id: 'def' },
      { ref: { game_id: 't2' }, qty: 1, pool_id: 'altar' },
      { ref: { game_id: 't3' }, qty: 1, pool_id: 'gone' }, // dangling → default/headerless
    ],
  })
  const shape = out.content.map((c) => (c.type === 'pool' ? `pool:${c.pool.name}` : `t:${c.treasure.ref.game_id}`))
  // headerless default group first (t1, dangling t3), then the Altar header + t2
  assert.deepEqual(shape, ['t:t3', 't:t1', 'pool:Altar', 't:t2'])
})

test('keyed leaves an empty encounter with no content', () => {
  assert.deepEqual(keyed({ treasure: [] }).content, [])
})

test('migrateContent preserves a pool description as a markdown item (not dropped)', () => {
  const content = migrateContent({
    treasure_pools: [{ id: 'p1', name: 'Altar', description: '# hidden nook' }],
    treasure: [{ ref: { game_id: 'W:1' }, qty: 1, pool_id: 'p1' }],
  })
  const shape = content.map((c) => (c.type === 'pool' ? `pool:${c.pool.name}` : c.type === 'markdown' ? `md:${c.markdown.body}` : `t:${c.treasure.ref.game_id}`))
  assert.deepEqual(shape, ['pool:Altar', 'md:# hidden nook', 't:W:1']) // header, prose, then loot
})

test('migrateContent passes an already-migrated content list through, filling missing ids', () => {
  const out = migrateContent({ content: [{ type: 'markdown', markdown: { body: 'x' } }, { id: 'k', type: 'coin', coin: { gp: 1 } }] })
  assert.equal(out.length, 2)
  assert.ok(out[0].id) // minted
  assert.equal(out[1].id, 'k') // kept
  assert.equal(out[1].coin.gp, 1)
})

test('emptyContentItem builds the right empty payload per type, with an id', () => {
  for (const t of ['monster', 'hazard', 'affliction']) {
    const c = emptyContentItem(t)
    assert.ok(c.id && c.type === t && c.monster.ref.game_id === '' && c.monster.count === 1)
  }
  assert.deepEqual(emptyContentItem('skill_check').skill_check, { skill: 'Perception', dc: 0, description: '' })
  assert.deepEqual(emptyContentItem('markdown').markdown, { title: '', body: '' })
  assert.deepEqual(emptyContentItem('box_text').markdown, { title: '', body: '' })
  assert.deepEqual(emptyContentItem('pool').pool, { name: '', gate: null })
  assert.ok(emptyContentItem('treasure').treasure._key) // a keyed treasure line
  assert.deepEqual(emptyContentItem('coin').coin, {})
  assert.deepEqual(emptyContentItem('xp_award').xp_award, { amount: 0, reason: '' })
  assert.deepEqual(emptyContentItem('reward').reward, { kind: 'information', label: '', description: '' })
})

test('contentCurrency sums every coin item; contentInput cleans a coin (rounds, positive-only, keeps empty)', () => {
  const enc = {
    content: [
      { id: '1', type: 'coin', coin: { gp: 5, sp: 3 } },
      { id: '2', type: 'coin', coin: { gp: 2, cp: 1 } },
      { id: '3', type: 'coin', coin: {} }, // empty coin item — persists (contributes nothing)
    ],
  }
  assert.deepEqual(contentCurrency(enc), { cp: 1, sp: 3, gp: 7, pp: 0 }) // summed across coin items
  const coins = toEncounterInput(enc).content.filter((c) => c.type === 'coin')
  assert.equal(coins.length, 3) // every coin item persists, even the zeroed one
  assert.deepEqual(coins[0].coin, { gp: 5, sp: 3 })
  assert.deepEqual(coins[2].coin, {}) // positive-only cleaning still strips the zeros
  // un-migrated fallback: no content → the legacy currency field
  assert.deepEqual(contentCurrency({ currency: { gp: 9 } }), { gp: 9 })
})

test('keyed migrates XP awards to content xp_award items; emptyAward strips cleanly', () => {
  const out = keyed({ xp_awards: [{ amount: 30, reason: 'ally' }] })
  const a = out.content.find((c) => c.type === 'xp_award')
  assert.ok(a && a.xp_award.amount === 30)
  assert.deepEqual(stripKey(emptyAward()), { amount: 0, reason: '' })
})

test('awardInput coerces amount to a whole number, trims reason, drops _key', () => {
  assert.deepEqual(awardInput({ _key: 'k', amount: '30', reason: '  ally  ' }), { amount: 30, reason: 'ally' })
  // Fractional input is rounded — the API's Go int rejects a non-integer JSON number
  // outright, which would fail the whole PUT as an opaque "Save failed".
  assert.deepEqual(awardInput({ amount: 2.5 }), { amount: 3, reason: '' })
})

test('isCombatRoom: unset/combat are combat; other room types are not', () => {
  assert.equal(isCombatRoom(undefined), true)
  assert.equal(isCombatRoom(''), true)
  assert.equal(isCombatRoom('combat'), true)
  assert.equal(isCombatRoom('knowledge'), false)
  assert.equal(isCombatRoom('social'), false)
})

test('keyed migrates rewards to content reward items; emptyReward strips cleanly', () => {
  const out = keyed({ rewards: [{ kind: 'item', label: 'book' }] })
  const r = out.content.find((c) => c.type === 'reward')
  assert.ok(r && r.reward.label === 'book')
  assert.deepEqual(stripKey(emptyReward()), { kind: 'information', label: '', description: '' })
})

test('rewardInput trims the label, keeps kind/description, drops _key', () => {
  assert.deepEqual(rewardInput({ _key: 'k', kind: 'ally', label: '  Augrael  ', description: 'd' }), {
    kind: 'ally',
    label: 'Augrael',
    description: 'd',
  })
})

test('toEncounterInput sends room_type + rewards, keeping even a blank-label row', () => {
  const enc = keyed({
    name: 'x',
    room_type: 'knowledge',
    rewards: [
      { kind: 'information', label: "Belcorra's history", description: '# lore' },
      { kind: 'item', label: '  ', description: 'blank label' }, // kept (in-progress work)
    ],
  })
  const input = toEncounterInput(enc)
  assert.equal(input.room_type, 'knowledge')
  const rewards = input.content.filter((c) => c.type === 'reward').map((c) => c.reward)
  assert.deepEqual(rewards, [
    { kind: 'information', label: "Belcorra's history", description: '# lore' },
    { kind: 'item', label: '', description: 'blank label' },
  ])
})

test('toEncounterInput defaults room_type to combat when unset', () => {
  assert.equal(toEncounterInput(keyed({ name: 'x' })).room_type, 'combat')
})

test('keyed migrates skill checks into content; emptySkillCheck strips cleanly', () => {
  const out = keyed({ skill_checks: [{ skill: 'Perception', dc: 12 }] })
  const s = out.content.find((c) => c.type === 'skill_check')
  assert.ok(s && s.skill_check.skill === 'Perception')
  assert.deepEqual(stripKey(emptySkillCheck()), { skill: '', dc: 0, description: '' })
})

test('skillCheckInput trims skill, coerces dc to a whole number, drops _key', () => {
  assert.deepEqual(skillCheckInput({ _key: 'k', skill: '  Nature ', dc: '15', description: 'd' }), {
    skill: 'Nature',
    dc: 15,
    description: 'd',
  })
  // A fractional DC is rounded — the API's Go int rejects a non-integer JSON number,
  // which would fail the whole PUT as an opaque "Save failed".
  assert.equal(skillCheckInput({ skill: 'Perception', dc: 12.5 }).dc, 13)
})

test('skillCheckInput serializes the richer fields (xhwl), omitting empties', () => {
  const out = skillCheckInput({
    _key: 'k',
    skill: 'Thievery',
    dc: 25,
    successes: 4,
    alternatives: [
      { skill: '  Religion ', dc: '20' },
      { skill: '', dc: 18 }, // dc only → kept (partial, in-progress)
      { skill: 'Arcana', dc: 0 }, // skill only → kept (partial, in-progress)
      { skill: '', dc: 0 }, // entirely blank → dropped (nothing to preserve)
    ],
    outcomes: { crit_success: 'extra clue', success: '', failure: 'alarm', crit_failure: '   ' },
  })
  assert.equal(out.successes, 4)
  assert.deepEqual(out.alternatives, [
    { skill: 'Religion', dc: 20 },
    { skill: '', dc: 18 },
    { skill: 'Arcana', dc: 0 },
  ]) // the fully-blank row is dropped; the three with any data are kept
  assert.deepEqual(out.outcomes, { crit_success: 'extra clue', failure: 'alarm' })

  // Defaults stay absent: successes 1 (or 0), no alternatives, no outcomes.
  const bare = skillCheckInput({ skill: 'Perception', dc: 12, successes: 1 })
  assert.equal('successes' in bare, false)
  assert.equal('alternatives' in bare, false)
  assert.equal('outcomes' in bare, false)
})

test('loadoutItemInput drops _key, floors qty at 1, includes variant only when set (0o77)', () => {
  assert.deepEqual(loadoutItemInput({ _key: 'k', ref: { game_id: 'w' }, qty: 3 }), { ref: { game_id: 'w' }, qty: 3 })
  assert.deepEqual(loadoutItemInput({ ref: { game_id: 'w' }, qty: 0 }), { ref: { game_id: 'w' }, qty: 1 }) // floored
  assert.deepEqual(loadoutItemInput({ ref: { base: { game_id: 'w' } }, qty: 1, variant: '+1' }), {
    ref: { base: { game_id: 'w' } }, qty: 1, variant: '+1',
  })
})

test('monsterInput cleans the loadout (drops ref-less rows + _keys, omits when empty)', () => {
  const withLoad = monsterInput({
    _key: 'm', ref: { game_id: 'M:1' }, count: 3, adjustment: 'elite', nickname: 'Bite Bite',
    loadout: [
      { _key: 'a', ref: { game_id: 'shortsword' }, qty: 3 },
      { _key: 'b', ref: { game_id: '' }, qty: 1 }, // ref-less → dropped
    ],
  })
  assert.equal('_key' in withLoad, false)
  assert.deepEqual(withLoad.loadout, [{ ref: { game_id: 'shortsword' }, qty: 3 }])
  // The stripKey→monsterInput swap must still carry the non-loadout fields.
  assert.equal(withLoad.count, 3)
  assert.equal(withLoad.adjustment, 'elite')
  assert.equal(withLoad.nickname, 'Bite Bite')
  assert.deepEqual(withLoad.ref, { game_id: 'M:1' })

  // No usable loadout → the field is omitted entirely.
  const bare = monsterInput({ _key: 'm', ref: { game_id: 'M:1' }, count: 1, loadout: [{ ref: { game_id: '' } }] })
  assert.equal('loadout' in bare, false)
  const none = monsterInput({ _key: 'm', ref: { game_id: 'M:1' }, count: 1 })
  assert.equal('loadout' in none, false)
})

test('keyed keys loadout items inside migrated monster content (LoadoutView keys rows on it)', () => {
  const out = keyed({ monsters: [{ ref: { game_id: 'M:1' }, count: 1, loadout: [{ ref: { game_id: 'shortsword' }, qty: 3 }] }] })
  const m = out.content.find((c) => c.type === 'monster')
  assert.ok(m.monster.loadout[0]._key, 'loadout item got a _key')
  // A monster with no loadout survives keyed() without a crash (empty array).
  const none = keyed({ monsters: [{ ref: { game_id: 'M:1' }, count: 1 }] }).content.find((c) => c.type === 'monster')
  assert.deepEqual(none.monster.loadout, [])
})

test('skillCheckLabel renders base, successes, and alternatives', () => {
  assert.equal(skillCheckLabel({ skill: 'Perception', dc: 18 }), 'Perception DC 18')
  assert.equal(skillCheckLabel({ skill: 'Thievery', dc: 25, successes: 4 }), 'Thievery DC 25 ×4')
  assert.equal(
    skillCheckLabel({ skill: 'Thievery', dc: 22, alternatives: [{ skill: 'Religion', dc: 20 }] }),
    'Thievery DC 22 or Religion DC 20',
  )
})

test('toEncounterInput sends skill checks, keeping rows still missing skill or dc', () => {
  const enc = keyed({
    name: 'x',
    skill_checks: [
      { skill: 'Perception', dc: 12, description: 'spot the planks' },
      { skill: '', dc: 10 }, // no skill yet → kept
      { skill: 'Society', dc: 0 }, // no dc yet → kept
    ],
  })
  const input = toEncounterInput(enc)
  const checks = input.content.filter((c) => c.type === 'skill_check').map((c) => c.skill_check)
  assert.deepEqual(checks, [
    { skill: 'Perception', dc: 12, description: 'spot the planks' },
    { skill: '', dc: 10, description: '' },
    { skill: 'Society', dc: 0, description: '' },
  ])
})

test('incomingLinks: siblings pointing here, deduped, with connected status + label', () => {
  const siblings = [
    { id: 1, name: 'A', exits: [{ to_encounter_id: '5', label: 'north' }] }, // → here (5)
    { id: 2, name: 'B', exits: [{ to_encounter_id: '9' }] }, // points elsewhere → not incoming
    { id: 3, name: 'C', exits: [{ to_encounter_id: '5' }, { to_encounter_id: '5' }] }, // dup → one entry
    { id: 5, name: 'Self', exits: [] }, // self → excluded
  ]
  const currentExits = [{ to_encounter_id: '3' }] // this room (5) already links back to C → two-way
  const inc = incomingLinks('5', siblings, currentExits)
  assert.deepEqual(
    inc.map((i) => [i.name, i.connected]),
    [
      ['A', false], // A→here, no back-link yet
      ['C', true], // C→here and here→C
    ],
  )
  assert.equal(inc.find((i) => i.name === 'A').label, 'north')
})

test('keyed stamps a _key on every exit; emptyExit strips cleanly', () => {
  const out = keyed({ exits: [{ to_encounter_id: 'a2', label: 'north' }] })
  assert.ok(out.exits[0]._key)
  assert.deepEqual(stripKey(emptyExit()), { to_encounter_id: '', label: '', secret: false, skill: '', dc: 0, kind: '' })
})

test('exitInput keeps target/secret/skill, trims label + skill, rounds DC, drops _key', () => {
  assert.deepEqual(exitInput({ _key: 'k', to_encounter_id: 'a2', label: '  north door ', secret: true, skill: ' Perception ', dc: 18.4 }), {
    to_encounter_id: 'a2',
    label: 'north door',
    secret: true,
    skill: 'Perception',
    dc: 18,
  })
  assert.equal(exitInput({ to_encounter_id: 'a2', kind: 'locked' }).kind, 'locked')
})

test('toEncounterInput keeps every exit row with its secret/skill/dc (blank placeholder trimmed)', () => {
  const enc = keyed({
    name: 'x',
    exits: [
      { to_encounter_id: 'a2', label: 'hidden panel', secret: true, skill: 'Perception', dc: 18 }, // secret door w/ check
      { to_encounter_id: '', label: 'Exterior' }, // external
      { to_encounter_id: '', label: '  ' }, // blank placeholder — kept (label trimmed to '')
    ],
  })
  const input = toEncounterInput(enc)
  assert.deepEqual(input.exits, [
    { to_encounter_id: 'a2', label: 'hidden panel', secret: true, skill: 'Perception', dc: 18 },
    { to_encounter_id: '', label: 'Exterior', secret: false, skill: '', dc: 0 },
    { to_encounter_id: '', label: '', secret: false, skill: '', dc: 0 },
  ])
})

test('toEncounterInput sends XP awards, keeping blank/zero-amount ones', () => {
  const enc = keyed({
    name: 'x',
    xp_awards: [
      { amount: 30, reason: 'gained Augrael' },
      { amount: 0, reason: 'typed then cleared' }, // no XP yet → kept
      { amount: '', reason: '' }, // blank → kept
    ],
  })
  const input = toEncounterInput(enc)
  const awards = input.content.filter((c) => c.type === 'xp_award').map((c) => c.xp_award)
  assert.deepEqual(awards, [
    { amount: 30, reason: 'gained Augrael' },
    { amount: 0, reason: 'typed then cleared' },
    { amount: 0, reason: '' },
  ])
})

test('treasureLineInput strips _key and drops an empty value_tiers, keeps a set one', () => {
  // Empty tiers (all null) — the API rejects it, so it must not be sent.
  const empty = treasureLineInput({ _key: 'k', ref: { game_id: 'g' }, qty: 1, value_tiers: {} })
  assert.ok(!('_key' in empty))
  assert.ok(!('value_tiers' in empty))
  // One tier set → kept (with the pool_id and ref intact).
  const set = treasureLineInput({ _key: 'k', ref: { game_id: 'g' }, qty: 1, pool_id: 'p1', value_tiers: { success: 4000 } })
  assert.deepEqual(set, { ref: { game_id: 'g' }, qty: 1, pool_id: 'p1', value_tiers: { success: 4000 } })
})

test('emptyPool has a stable id and empty content', () => {
  const p = emptyPool('altar')
  assert.ok(typeof p.id === 'string' && p.id.length > 0)
  assert.equal(p.name, 'altar')
  assert.equal(p.description, '')
  assert.equal(p.gate, null)
})

test('keyed + toEncounterInput: a named/gated pool becomes a content header; empty unused pools drop', () => {
  const enc = keyed({
    name: 'Loot',
    treasure_pools: [
      { id: 'p1', name: 'altar', gate: { skill: 'Perception', dc: 18 } },
      { id: 'p2', name: '', gate: null }, // empty + unused → no header
      { id: 'p3', name: 'thief', gate: null }, // named → header
    ],
    treasure: [{ ref: { game_id: 'Weapons:1' }, qty: 1, pool_id: 'p1' }],
  })
  const pools = toEncounterInput(enc).content.filter((c) => c.type === 'pool').map((c) => c.pool)
  assert.deepEqual(pools.map((p) => p.name), ['altar', 'thief'])
  assert.deepEqual(pools[0].gate, { skill: 'Perception', dc: 18 })
})

test('contentInput keeps partial pool gates (in-progress work is never dropped)', () => {
  const enc = keyed({
    name: 'x',
    treasure_pools: [
      { id: 'p1', name: 'altar', gate: { skill: 'Perception', dc: 0 } }, // skill only → gate kept partial
      { id: 'p2', name: '', gate: { skill: '', dc: 5 } }, // dc only → gate kept partial
      { id: 'p3', name: '', gate: { skill: 'Perception', dc: 18 } }, // complete gate → kept
    ],
    treasure: [],
  })
  const pools = toEncounterInput(enc).content.filter((c) => c.type === 'pool').map((c) => c.pool)
  const altar = pools.find((p) => p.name === 'altar')
  assert.deepEqual(altar.gate, { skill: 'Perception', dc: 0 }) // skill-only gate preserved
  assert.ok(pools.some((p) => p.gate && p.gate.dc === 5 && p.gate.skill === '')) // dc-only gate preserved
  assert.ok(pools.some((p) => p.gate && p.gate.dc === 18)) // complete gate kept
})

test('gateInput returns null only for an entirely blank gate', () => {
  const enc = keyed({
    name: 'x',
    treasure_pools: [{ id: 'p1', name: 'shelf', gate: { skill: '', dc: 0 } }], // nothing entered → ungated
    treasure: [],
  })
  const pool = toEncounterInput(enc).content.find((c) => c.type === 'pool').pool
  assert.equal(pool.name, 'shelf')
  assert.equal(pool.gate, null) // blank gate collapses to ungated
})

test('gpToCp/cpToGp: empty is null (unvalued), not 0 — the floor-vs-valued distinction', () => {
  // The crux of the floor logic: Number('') === 0, so '' must stay null (unvalued),
  // distinct from '0' (a valued 0-gp trophy).
  assert.equal(gpToCp(''), null) // cleared → unvalued (floors the total)
  assert.equal(gpToCp('0'), 0) // explicit zero → valued 0
  assert.equal(gpToCp('2'), 200)
  assert.equal(gpToCp('2.5'), 250)
  assert.ok(Number.isNaN(gpToCp('abc'))) // garbage → NaN (budget routes to unpriced)
  assert.equal(cpToGp(null), '') // unvalued → blank input
  assert.equal(cpToGp(0), 0) // valued 0 → shows 0, not blank
  assert.equal(cpToGp(200), 2)
})

test('hasTreasureContent drops a BLANK custom row but keeps one with a name or value', () => {
  // A freshly-added "+ custom item" (empty name, null value) must not persist as a
  // ghost row; content in either field keeps it.
  assert.equal(hasTreasureContent({ ref: customTreasureRef('', null) }), false) // blank → dropped
  assert.equal(hasTreasureContent({ ref: customTreasureRef('peridot', null) }), true) // name only
  assert.equal(hasTreasureContent({ ref: customTreasureRef('', 0) }), true) // value 0 (trophy)
  assert.equal(hasTreasureContent({ ref: customTreasureRef('  ', null) }), false) // whitespace name → dropped
  // isCustomTreasure still matches the blank row so it renders while being edited.
  assert.equal(isCustomTreasure({ ref: customTreasureRef('', null) }), true)
})

test('toEncounterInput keeps a custom (freeform) treasure line and strips _key', () => {
  const enc = keyed({
    name: 'Loot',
    treasure: [
      withKey({ ref: customTreasureRef('gold tooth', 400), qty: 1 }),
      emptyTreasure(), // unfilled → kept (in-progress work)
    ],
  })
  const input = toEncounterInput(enc)
  const treasure = input.content.filter((c) => c.type === 'treasure')
  assert.equal(treasure.length, 2)
  assert.deepEqual(treasure[0].treasure.ref, { json: { name: 'gold tooth', value_cp: 400 } })
  assert.ok(!('_key' in treasure[0].treasure))
  assert.equal(treasure[1].treasure.ref.game_id, '') // empty placeholder persists
})

test('toEncounterInput keeps a templated (derived) monster whose ref carries base.game_id', () => {
  const enc = keyed({
    name: 'Elite',
    monsters: [{ ref: { base: { game_id: 'Monsters:1' } }, patches: [], count: 1 }],
  })
  const input = toEncounterInput(enc)
  const monsters = input.content.filter((c) => c.type === 'monster')
  assert.equal(monsters.length, 1)
  assert.equal(monsters[0].monster.ref.base.game_id, 'Monsters:1')
})

test('buildInput keeps status for a draft (a normal save echoes it)', () => {
  const input = buildInput({ name: 'x', status: 'draft' })
  assert.equal(input.status, 'draft')
})

test('buildInput strips status for a released encounter (release is its own endpoint)', () => {
  // A regular save/move of a released encounter must not carry status, or the
  // PUT would move it — release owns that transition.
  const input = buildInput({ name: 'x', status: 'released' })
  assert.ok(!('status' in input))
})

test('toEncounterInput defaults chapter_id to "" (Unsorted) and omits absent status', () => {
  const input = toEncounterInput({ name: 'x' })
  assert.equal(input.chapter_id, '') // moving to Unsorted / no chapter
  assert.ok(!('status' in input)) // status omitted when the encounter has none
  assert.deepEqual(input.content, [])
})

test('toEncounterInput echoes a party override when set, omits it when null (inherit)', () => {
  const withOverride = toEncounterInput(keyed({ name: 'x', party_level: 7, party_size: 5 }))
  assert.equal(withOverride.party_level, 7)
  assert.equal(withOverride.party_size, 5)

  // Omitting a nil override lets the full-replace PUT clear it back to inherit.
  const inheriting = toEncounterInput(keyed({ name: 'x' }))
  assert.ok(!('party_level' in inheriting))
  assert.ok(!('party_size' in inheriting))
})

test('clearSaveErrorOnSave clears the banner only when the SAME record saves (id-keyed)', () => {
  const err = { what: 'encounter “Goblins”', id: 'e1' }
  // A different record saving must NOT clear record e1's warning.
  assert.deepEqual(clearSaveErrorOnSave(err, { id: 'e2' }), err)
  // The same record saving clears it.
  assert.equal(clearSaveErrorOnSave(err, { id: 'e1' }), null)
  // id type mismatch (number vs string) still matches (list id vs URL id).
  assert.equal(clearSaveErrorOnSave({ what: 'x', id: 42 }, { id: '42' }), null)
})

test('clearSaveErrorOnSave is a no-op when there is no banner, no saved record, or no ids', () => {
  const err = { what: 'x', id: 'e1' }
  assert.equal(clearSaveErrorOnSave(null, { id: 'e1' }), null) // nothing to clear
  assert.deepEqual(clearSaveErrorOnSave(err, null), err) // no saved record
  assert.deepEqual(clearSaveErrorOnSave(err, {}), err) // saved has no id → can't match, keep banner
  assert.deepEqual(clearSaveErrorOnSave({ what: 'x' }, { id: 'e1' }), { what: 'x' }) // banner has no id
})

test('toEncounterInput: room view fields go out in write shape, null when unset (muz0.7)', () => {
  const set = toEncounterInput({ name: 'A', map_region: { x: 1, y: 2, w: 3, h: 4, extra: 1 }, map_image: { key: 'maps/c/encounters/e/a.png', url: '/maps/c/encounters/e/a.png', width: 10, height: 20 } })
  assert.deepEqual(set.map_region, { x: 1, y: 2, w: 3, h: 4 })
  assert.deepEqual(set.map_image, { key: 'maps/c/encounters/e/a.png', width: 10, height: 20 }) // no url: the API's strict decoder rejects it
  const unset = toEncounterInput({ name: 'A' })
  assert.equal(unset.map_region, null)
  assert.equal(unset.map_image, null)
})

test('roomNeighbours: own linked exits first, then rooms that lead here; deduped, deleted skipped (muz0.8)', () => {
  const siblings = [
    { id: 'a', name: 'A1', exits: [{ to_encounter_id: 'me', label: 'stairs' }] },
    { id: 'b', name: 'A2', exits: [{ to_encounter_id: 'me', label: 'back door' }] },
    { id: 'c', name: '', exits: [] },
    { id: 'me', name: 'Me', exits: [] },
  ]
  const exits = [
    { to_encounter_id: 'c', label: 'hall' },
    { to_encounter_id: 'gone', label: 'deleted' },
    { to_encounter_id: '', label: 'Exterior' },
    { to_encounter_id: 'a', label: 'up' },
    { to_encounter_id: 'c', label: 'second door' },
  ]
  assert.deepEqual(roomNeighbours('me', exits, siblings), [
    { id: 'c', name: 'Untitled', label: 'hall' },
    { id: 'a', name: 'A1', label: 'up' },
    { id: 'b', name: 'A2', label: 'leads here' },
  ])
  assert.deepEqual(roomNeighbours('me', [], []), [])
})

test('canonicalStatus reads legacy draft/run (and missing) as the lifecycle names', () => {
  assert.equal(canonicalStatus('draft'), 'prepared')
  assert.equal(canonicalStatus(undefined), 'prepared')
  assert.equal(canonicalStatus('run'), 'executing')
  assert.equal(canonicalStatus('complete'), 'complete')
  assert.equal(canonicalStatus('released'), 'released')
})

test('statusRollup counts a chapter in lifecycle order, dropping zeros', () => {
  const encs = [{ status: 'complete' }, { status: 'draft' }, { status: 'prepared' }, { status: 'run' }, { status: 'released' }, { status: 'skipped' }]
  assert.deepEqual(statusRollup(encs), [['prepared', 2], ['executing', 1], ['complete', 1], ['skipped', 1], ['released', 1]])
  assert.deepEqual(statusRollup([]), [])
})

test('toEncounterInput sends closeout_notes (empty string clears)', () => {
  assert.equal(toEncounterInput({ name: 'x', closeout_notes: 'skipped' }).closeout_notes, 'skipped')
  assert.equal(toEncounterInput({ name: 'x' }).closeout_notes, '')
})

test('isDone: complete, skipped and released are closed out; the rest are not', () => {
  for (const s of ['complete', 'skipped', 'released']) assert.equal(isDone(s), true, s)
  for (const s of ['prepared', 'executing', 'draft', 'run', undefined]) assert.equal(isDone(s), false, String(s))
})

test('creatures lists each creature by kill key; gearLeftBehind mirrors the API (77l2)', async () => {
  const { creatures, gearLeftBehind } = await import('./model.js')
  const content = [
    { id: 'm1', type: 'monster', monster: { ref: { game_id: 'g' }, count: 2 } },
    { id: 'h1', type: 'hazard', monster: { ref: { game_id: 'trap' }, count: 1 } },
    { id: 'b', type: 'monster', monster: { ref: { game_id: 'boss' }, count: 0 } },
  ]
  assert.deepEqual(
    creatures(content, (c) => c.id),
    [{ key: 'm1:1', label: 'm1 #1' }, { key: 'm1:2', label: 'm1 #2' }, { key: 'b:1', label: 'b' }],
  )
  const kills = { 'm1:1': { killed: true } }
  assert.equal(gearLeftBehind({ qty: 1, from_creature: 'm1:1' }, content, kills), false)
  assert.equal(gearLeftBehind({ qty: 1, from_creature: 'm1:2' }, content, kills), true)
  assert.equal(gearLeftBehind({ qty: 1, from_creature: 'm1:2', qty_moving: 1 }, content, kills), false)
  assert.equal(gearLeftBehind({ qty: 1, from_creature: 'h1:1' }, content, kills), false) // hazards aren't sources
  assert.equal(gearLeftBehind({ qty: 1, from_creature: 'm1:3' }, content, kills), false) // dangling
  assert.equal(gearLeftBehind({ qty: 1 }, content, kills), false)
})

test('ugom.2: an image item starts blank and its input drops the read-only url', () => {
  assert.deepEqual(emptyContentItem('image').image, { key: '', caption: '', alt: '' })
  const out = toEncounterInput({
    name: 'E',
    content: [{ id: 'i1', type: 'image', image: { key: 'maps/g/encounters/e/a.png', url: '/maps/g/encounters/e/a.png', caption: ' The altar ', alt: ' an altar ' } }],
  }).content
  assert.deepEqual(out, [{ id: 'i1', type: 'image', image: { key: 'maps/g/encounters/e/a.png', caption: 'The altar', alt: 'an altar' } }])
})

test('migrateContent turns read-aloud text blocks into box text (0pjt)', () => {
  const content = migrateContent({
    text_blocks: [
      { title: 'Read-aloud', body: 'The door creaks.' },
      { title: '', body: '> A cold wind blows.\n>\n> Torches gutter.' },
      { title: 'Boxed Text', body: 'Hi' },
      { title: 'Notes', body: 'The ogre is asleep.\n> quoted line' },
      { title: 'Reading the runes', body: 'DC 15' },
      { title: '', body: '    > code, not a quote' },
    ],
  })
  assert.deepEqual(content.map((c) => c.type), ['box_text', 'box_text', 'box_text', 'markdown', 'markdown', 'markdown'])
  assert.deepEqual(content[0].markdown, { title: 'Read-aloud', body: 'The door creaks.' })
  assert.equal(content[1].markdown.body, 'A cold wind blows.\n\nTorches gutter.')
  assert.equal(content[3].markdown.body, 'The ogre is asleep.\n> quoted line')
})

test('usesRoomTools: a bare one-off uses none; any dungeon field turns them on (ztiq)', () => {
  assert.equal(usesRoomTools({ name: 'x', room_type: 'combat', exits: [], preconditions: [], repeats: ' ' }), false)
  for (const f of [
    { chapter_id: 'c1' },
    { room_type: 'social' },
    { exits: [{ label: 'Exterior' }] },
    { preconditions: [{ note: 'after A11' }] },
    { repeats: 'once per night' },
    { map_image: { url: 'u' } },
    { map_region: { x: 0, y: 0, w: 1, h: 1 } },
  ]) {
    assert.equal(usesRoomTools(f), true, JSON.stringify(f))
  }
})

test('gql1.1: the save body carries the encounter source (null clears) and each row source', async () => {
  const { toEncounterInput } = await import('./model.js')
  const enc = { name: 'A1', source: { page: 12 }, content: [{ id: 'x', type: 'xp_award', xp_award: { amount: 30 }, source: { page: 13 } }, { id: 'y', type: 'xp_award', xp_award: { amount: 10 } }] }
  const input = toEncounterInput(enc)
  assert.deepEqual(input.source, { page: 12 })
  assert.deepEqual(input.content[0].source, { page: 13 })
  assert.equal('source' in input.content[1], false)
  assert.equal(toEncounterInput({ name: 'B' }).source, null)
})

test('gql1.8: adoptAddedLines takes the API-added gear lines before the first pool', async () => {
  const { adoptAddedLines } = await import('./model.js')
  const cur = [{ id: 'm', type: 'monster' }, { id: 'p', type: 'pool' }, { id: 't', type: 'treasure', treasure: {} }]
  assert.equal(adoptAddedLines(cur, cur), null)
  const g = { id: 'g1', type: 'treasure', treasure: { from_creature: 'm:1', ref: { game_id: 'Weapons:1' }, qty: 1 } }
  const next = adoptAddedLines(cur, [...cur, g])
  assert.deepEqual(next.map((c) => c.id), ['m', 'g1', 'p', 't'])
  assert.ok(next[1].treasure._key)
  assert.equal(next[1].treasure.from_creature, 'm:1')
})

test('gql1.7: lineEntry is the catalog entry for a game_id, else the block in ref.json', async () => {
  const { lineEntry } = await import('./model.js')
  const cat = { name: 'Catalog' }
  const of = (id) => (id === 'H:1' ? cat : null)
  assert.equal(lineEntry({ ref: { game_id: 'H:1', json: { name: 'stale' } } }, of), cat) // a catalog id wins over a stray json
  assert.equal(lineEntry({ ref: { base: { game_id: 'H:1' }, json: { name: 'derived' } } }, of), cat)
  assert.deepEqual(lineEntry({ ref: { json: { name: 'Mine' } } }, of), { name: 'Mine' })
  assert.equal(lineEntry({ ref: { game_id: 'H:2' } }, of), null) // not loaded yet
  assert.equal(lineEntry({ ref: {} }, of), null)
})

test('f3vv: monsterInput keeps no_xp on the saved row', () => {
  assert.equal(monsterInput({ _key: 'k', ref: { game_id: 'g' }, count: 1, no_xp: true }).no_xp, true)
})

test('syys: monsterTitle is the one title, typed name > Lab name / templated book name > "not loaded"; creatureName uses it', () => {
  const entryOf = (id) => (id === 'M:1' ? { name: 'Ogre' } : null)
  const elite = { ref: { game_id: 'M:1' }, adjustment: 'elite', count: 1 }
  assert.equal(monsterTitle(elite, entryOf), 'Elite Ogre')
  assert.equal(monsterTitle({ ...elite, nickname: 'Big Grug' }, entryOf), 'Big Grug')
  assert.equal(monsterTitle({ ref: { game_id: 'M:9' } }, entryOf), 'Creature (not loaded)')
  assert.equal(monsterTitle({ ref: { game_id: '' } }, entryOf), '')
  assert.equal(creatureName({ monster: elite }, entryOf), 'Elite Ogre')
  assert.equal(creatureName({ type: 'hazard', monster: { ref: { game_id: 'H:9' } } }, entryOf), 'Hazard (not loaded)')
  assert.equal(creatureName({ type: 'monster', monster: { ref: { game_id: 'M:9' } } }, entryOf), 'Creature (not loaded)')
})
