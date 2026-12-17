import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activeEncounter, combatXpReplaced, pendingRewards, withoutResolution, toEncounterInput, tickOutcome, FOUGHT } from './model.js'
import { rollupEncounters } from './budget.js'

// n4ol, mirroring the API (resolutions_test.go) and the architect's XP rule:
// XP = combat XP (0 if a tick replaces it) + earned awards; pending isn't counted.
const res = (id, replaces) => ({ id, type: 'resolution', resolution: { name: id, ...(replaces ? { replaces_combat_xp: true } : {}) } })
const xp = (id, amount, if_resolved) => ({ id, type: 'xp_award', xp_award: { amount, reason: id }, ...(if_resolved ? { if_resolved } : {}) })
const coin = (id, gp, if_resolved) => ({ id, type: 'coin', coin: { gp }, ...(if_resolved ? { if_resolved } : {}) })
const enc = { id: 'e', name: 'E', content: [res('defeated'), res('talked', true), xp('story', 50, ['talked']), coin('cash', 30, ['defeated', 'talked']), coin('always', 5)] }
const ids = (e) => activeEncounter(e).content.map((c) => c.id).join(' ')

test('unticked rewards are pending: shown elsewhere, not in the active encounter', () => {
  assert.equal(ids(enc), 'defeated talked always')
  assert.deepEqual(pendingRewards(enc).map((c) => c.id), ['cash'])
  assert.equal(combatXpReplaced(enc), false)
  const talked = { ...enc, resolutions: ['talked'] }
  assert.equal(ids(talked), 'defeated talked story cash always')
  assert.equal(combatXpReplaced(talked), true)
  assert.equal(combatXpReplaced({ ...enc, resolutions: ['defeated'] }), false)
})

test('rollup: a replacing tick zeroes combat XP and counts the earned award', () => {
  const xpOf = (e) => rollupEncounters([e], () => null, () => ({ level: 1, size: 4 })).rows[0].xp
  assert.equal(xpOf(enc), 0) // no creatures; the tagged award is pending
  assert.equal(xpOf({ ...enc, resolutions: ['talked'] }), 50)
})

test('removing an outcome untags its rewards and clears its tick; the save carries tags and ticks', () => {
  const p = withoutResolution({ ...enc, resolutions: ['talked'] }, enc.content, 'talked')
  assert.equal(p.content.some((c) => c.id === 'talked'), false)
  assert.deepEqual(p.content.find((c) => c.id === 'cash').if_resolved, ['defeated'])
  assert.deepEqual(p.resolutions, [])
  const input = toEncounterInput({ ...enc, resolutions: ['talked'] })
  assert.deepEqual(input.resolutions, ['talked'])
  assert.deepEqual(input.content.find((c) => c.id === 'talked').resolution, { name: 'talked', note: '', replaces_combat_xp: true })
  assert.deepEqual(input.content.find((c) => c.id === 'story').if_resolved, ['talked'])
})

test('fought is built in: earned with no ticks; a replacing tick drops it, re-ticking it drops those', () => {
  const e = { content: [res('talk', true), res('fled'), coin('loot', 10, [FOUGHT]), coin('bribe', 5, ['talk'])] }
  assert.deepEqual(pendingRewards(e).map((c) => c.id), ['bribe'])
  assert.deepEqual(tickOutcome(e, 'fled', true), ['fought', 'fled'])
  assert.deepEqual(tickOutcome(e, 'talk', true), ['talk'])
  assert.deepEqual(tickOutcome({ ...e, resolutions: ['talk', 'fled'] }, FOUGHT, true), ['fled', 'fought'])
  // fled: the GM unticks Fought and the fought-only loot goes pending (architect's case)
  const fled = { ...e, resolutions: tickOutcome({ ...e, resolutions: ['fought', 'fled'] }, FOUGHT, false) }
  assert.deepEqual(fled.resolutions, ['fled'])
  assert.deepEqual(pendingRewards(fled).map((c) => c.id), ['loot', 'bribe'])
})
