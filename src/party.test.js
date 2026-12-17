import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolveParty, PARTY_DEFAULT, sourceLabel, partyFields } from './party.js'

test('resolveParty falls back to the app default when nothing is set', () => {
  const r = resolveParty({})
  assert.equal(r.level, PARTY_DEFAULT.level)
  assert.equal(r.size, PARTY_DEFAULT.size)
  assert.equal(r.levelSource, 'default')
  assert.equal(r.sizeSource, 'default')
})

test('resolveParty inherits from campaign when chapter/encounter are unset', () => {
  const r = resolveParty({ campaign: { party_level: 5, party_size: 6 } })
  assert.equal(r.level, 5)
  assert.equal(r.size, 6)
  assert.equal(r.levelSource, 'campaign')
})

test('resolveParty: chapter overrides campaign', () => {
  const r = resolveParty({
    campaign: { party_level: 5, party_size: 4 },
    chapter: { party_level: 8 }, // size still inherits campaign
  })
  assert.equal(r.level, 8)
  assert.equal(r.levelSource, 'chapter')
  assert.equal(r.size, 4)
  assert.equal(r.sizeSource, 'campaign')
})

test('resolveParty: encounter overrides everything, per field', () => {
  const r = resolveParty({
    campaign: { party_level: 5, party_size: 4 },
    chapter: { party_level: 8, party_size: 5 },
    encounter: { party_level: 10 }, // size inherits chapter
  })
  assert.equal(r.level, 10)
  assert.equal(r.levelSource, 'encounter')
  assert.equal(r.size, 5)
  assert.equal(r.sizeSource, 'chapter')
})

test('resolveParty treats null and undefined as "inherit", 0 would pass through (but is invalid upstream)', () => {
  const r = resolveParty({
    campaign: { party_level: 3, party_size: 4 },
    chapter: { party_level: null, party_size: undefined },
  })
  assert.equal(r.level, 3) // chapter null -> inherit campaign
  assert.equal(r.levelSource, 'campaign')
})

test('sourceLabel maps sources to hints', () => {
  assert.equal(sourceLabel('chapter'), 'chapter')
  assert.equal(sourceLabel('campaign'), 'module')
  assert.equal(sourceLabel('default'), 'default')
  assert.equal(sourceLabel('encounter'), 'this encounter')
})

test('partyFields includes a field only when set (nil = omit, so full-replace clears)', () => {
  assert.deepEqual(partyFields({ party_level: 8, party_size: 4 }), { party_level: 8, party_size: 4 })
  assert.deepEqual(partyFields({ party_level: 8, party_size: null }), { party_level: 8 })
  assert.deepEqual(partyFields({ party_level: null, party_size: null }), {})
  assert.deepEqual(partyFields({}), {})
  assert.deepEqual(partyFields(null), {})
})

test('sourceLabel: the base layer is the module (oxgu.2), or your defaults without sign-in', () => {
  assert.equal(sourceLabel('campaign'), 'module')
  assert.equal(sourceLabel('campaign', { anon: true }), 'your defaults')
  assert.equal(sourceLabel('chapter'), 'chapter')
})
