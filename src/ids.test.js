import { test } from 'node:test'
import assert from 'node:assert/strict'
import { baseIds, idsOf, refGameId, sameRef } from './ids.js'
import { buildItemRef } from './itemRef.js'
import { buildMonsterRef } from './monsterRef.js'
import { bookItemLine, searchBookItems } from './itemQuery.js'
import { gameIdOf, hasRef, isCustomRef } from './model.js'
import { oldRowRecord } from './oldRow.js'
import { labSession } from './labSession.js'

const E1 = { entry_id: 'e1', game_id: 'g' }
const E2 = { entry_id: 'e2', game_id: 'g' } // another entry with the same game_id

test('a ref is looked up by its entry id, else its game_id, its own or its base’s', () => {
  assert.equal(refGameId(E1), 'e1')
  assert.equal(refGameId({ game_id: 'g' }), 'g')
  assert.equal(refGameId({ base: E1, modifications: [] }), 'e1')
  assert.equal(refGameId({ base: { game_id: 'g' } }), 'g')
  assert.equal(refGameId({ game_id: '' }), '')
  assert.equal(refGameId(undefined), '')
  assert.equal(gameIdOf({ ref: { base: E1 } }), 'e1')
  assert.equal(hasRef({ ref: { entry_id: 'e1' } }), true)
  assert.deepEqual(baseIds({ base: { ...E1, version: '1.4' } }), E1)
  assert.deepEqual(baseIds({ ...E1, version: '1.4' }), E1)
})

test('a ref with an entry id and json is no custom block', () => {
  assert.equal(isCustomRef({ entry_id: 'e1', json: { name: 'x' } }), false)
  assert.equal(isCustomRef({ json: { name: 'x' } }), true)
})

test('idsOf keeps only the ids there are, and moves them between prefixes', () => {
  assert.deepEqual(idsOf({ ...E1, name: 'x' }), E1)
  assert.deepEqual(idsOf({ game_id: 'g', entry_id: '' }), { game_id: 'g' })
  assert.deepEqual(idsOf({ effect_entry_id: 'e1', effect_game_id: 'g', grade: 2 }, { from: 'effect_' }), E1)
  assert.deepEqual(idsOf(E1, { to: 'template_' }), { template_entry_id: 'e1', template_game_id: 'g' })
})

test('built refs carry both ids at every place; an old ref stays as it was', () => {
  const item = buildItemRef(E1, [{ effect: { entry_id: 'r1', game_id: 'r', name: 'Striking' }, item: {} }])
  assert.deepEqual([item.base, item.modifications[0].effect_entry_id, item.modifications[0].effect_game_id], [E1, 'r1', 'r'])
  assert.deepEqual(buildItemRef(E1, []), E1)
  const creature = buildMonsterRef(E1, [{ template: { entry_id: 't1', game_id: 't', name: 'Elite' }, creature: {} }])
  assert.deepEqual([creature.base, creature.modifications], [E1, [{ template_entry_id: 't1', template_game_id: 't', template_name: 'Elite' }]])
  assert.deepEqual(buildMonsterRef(E1, []), E1)
  assert.deepEqual(buildMonsterRef({ game_id: 'g' }, []), { game_id: 'g' })
})

test('sameRef: by entry id, else by game_id; everything else must match too', () => {
  assert.equal(sameRef(E1, { ...E1 }), true)
  assert.equal(sameRef(E1, { game_id: 'g' }), true, 'an older copy')
  assert.equal(sameRef(E1, E2), false, 'two entries that share a game_id')
  assert.equal(sameRef({ entry_id: 'e1', game_id: 'old' }, E1), true, 'a renamed entry')
  assert.equal(sameRef({ game_id: 'g' }, { game_id: 'h' }), false)
  assert.equal(sameRef(E1, { json: { name: 'x' } }), false)
  assert.equal(sameRef({ json: { name: 'x' } }, { json: { name: 'x' } }), true)
  assert.equal(sameRef({ json: { name: 'x' } }, { json: { name: 'y' } }), false)
  const runed = (mod, base = E1) => ({ base, modifications: [{ effect_name: 'Striking', grade: 4, ...mod }], json: { name: 'S' } })
  assert.equal(sameRef(runed({ effect_entry_id: 'r1', effect_game_id: 'r' }), runed({ effect_game_id: 'r' }, { game_id: 'g' })), true)
  assert.equal(sameRef(runed({ effect_entry_id: 'r1', effect_game_id: 'r' }), runed({ effect_entry_id: 'r2', effect_game_id: 'r' })), false)
  assert.equal(sameRef(runed({ effect_game_id: 'r' }), runed({ effect_game_id: 'r', grade: 10 })), false)
})

test('a picked item keeps both ids, and its composed row those of the base item and the spell', async () => {
  assert.deepEqual(bookItemLine({ ...E1, name: 'x' }).ref, E1)
  const scroll = { entry_id: 's1', game_id: 's', name: 'Magic Scroll', type: 'equipment', edition: 'remastered' }
  const spell = { entry_id: 'q1', game_id: 'q', name: 'Quench', level: 3, edition: 'remastered' }
  const asked = []
  const api = {
    suggestItems: async (q) => (q === 'magic scroll' ? [scroll] : []),
    suggestSpells: async () => [spell],
    entryFull: async (id) => (asked.push(id), { stat_block: { variants: [{ name: '3rd', spell_rank: 3, level: 5 }] } }),
  }
  const [row] = await searchBookItems('scroll of quench', {}, api)
  assert.deepEqual(asked, ['s1'])
  assert.deepEqual([row.entry_id, row.game_id], ['q1', 'q'])
  assert.deepEqual(row.compose.spell, { entry_id: 'q1', game_id: 'q', name: 'Quench', rank: 3 })
  assert.deepEqual(bookItemLine(row).ref, { entry_id: 's1', game_id: 's' })
})

const entry = { name: 'Unseen Servant', 'game-id': 'g', 'entry-id': 'e1', edition: 'legacy', schema_version: 1.4, stat_block: {} }

test('Monster Lab’s record: template steps and base carry both ids', () => {
  const elite = { entry_id: 't1', game_id: 't', name: 'Elite', edition: 'legacy', current_schema_version: '1.0' }
  const { record } = oldRowRecord({ monster: { ref: E1, adjustment: 'elite' }, base: entry, templates: [{ ...elite, entry_id: 't2', edition: 'remastered', current_schema_version: '2.0' }, elite] })
  assert.deepEqual(record.base, { ...E1, version: '1.4' })
  assert.deepEqual(oldRowRecord({ monster: { ref: { game_id: 'g' } }, base: entry }).record.base, { game_id: 'g', version: '1.4' }, 'an old row learns nothing')
  assert.deepEqual(record.steps[0].params, { entry_id: 't1', game_id: 't', version: '1.0', name: 'Elite' })

  // A template already on the row, whose entry didn't load: the list has its version.
  const listed = (at, on = at) => oldRowRecord({
    monster: { ref: { base: E1, modifications: [{ ...idsOf(at, { to: 'template_' }), template_name: 'Elite' }] } },
    base: entry,
    stack: [{ template: { ...idsOf(on), name: 'Elite' }, creature: entry, templateData: null }],
    templates: [{ ...elite, entry_id: 't2', current_schema_version: '2.0' }, elite],
  }).record.steps[0].params
  assert.deepEqual(listed(elite), { entry_id: 't1', game_id: 't', version: '1.0', name: 'Elite' })
  assert.deepEqual(listed({ game_id: 't' }), { game_id: 't', version: '2.0', name: 'Elite' }, 'an old row has only the game_id, so the first with it')
  assert.throws(() => listed(elite, { ...elite, entry_id: 't2' }), /haven’t loaded/)
})

test('an old elite row keeps its entry id and the template’s when only its pronouns change', () => {
  let row = { ref: E1, adjustment: 'elite' }
  const value = { name: 'Unseen Servant', base: { ...E1, version: '1.4' }, steps: [] }
  const s = labSession({ monster: row, value, rest: {}, snapshot: entry, adjusted: { entry_id: 't1', game_id: 't', name: 'Elite' }, update: async (fn) => void (row = fn(row)), hold: () => () => {} })
  s.setIdentity({ pronouns: 'they' })
  assert.deepEqual([row.ref.base, row.ref.modifications[0].template_entry_id], [E1, 't1'])
})
