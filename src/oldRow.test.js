import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, tag } from '@521studios/monster-lab/engine'
import { oldRowRecord } from './oldRow.js'

const trait = (name) => ({ name, classes: ['alignment'] })
const base = (edition = 'legacy') => ({
  name: 'Goblin Warrior', 'game-id': 'md5', edition, schema_version: 1.4,
  stat_block: {
    creature_type: { level: -1, traits: [trait('Chaotic'), trait('Evil'), { name: 'Goblin' }] },
    senses: { perception: { value: 2 } },
    defense: { ac: { value: 16 }, saves: { fort: { value: 5 }, ref: { value: 7 }, will: { value: 3 } } },
    statistics: { dex: 3, skills: [{ name: 'Acrobatics', value: 5 }, { name: 'Stealth', value: 5 }] },
  },
})
const ELITE = { game_id: 'T:elite', name: 'Elite', edition: 'legacy', current_schema_version: '1.0' }
const LISTED = [{ ...ELITE, game_id: 'T:other', edition: 'remastered' }, ELITE]
const ref = (more) => ({ base: { game_id: 'Monsters:1' }, json: {}, ...more })
const overrides = (ov) => ref({ modifications: [{ instance_overrides: { pronouns: '', alignment: '', initiative: '', tweaks: [], ...ov } }] })
const bare = (steps) => steps.map(({ kind, params }) => ({ kind, params }))

test('a plain row: no steps, the catalog id, and the version as the Lab writes it', () => {
  assert.deepEqual(oldRowRecord({ monster: { ref: { game_id: 'Monsters:1' }, adjustment: 'none' }, base: base() }), {
    record: { name: 'Goblin Warrior', base: { game_id: 'md5', version: '1.4' }, steps: [] },
    overrides: null,
  })
  const whole = oldRowRecord({ monster: { ref: { game_id: 'g' } }, base: { ...base(), schema_version: 1.0 } })
  assert.equal(whole.record.base.version, '1.0', 'not "1"')
  assert.equal(whole.record.base.game_id, 'md5')
  const pinned = oldRowRecord({ monster: { ref: { game_id: 'g', version: '1.3' } }, base: { ...base(), 'game-id': undefined } })
  assert.deepEqual(pinned.record.base, { game_id: 'g', version: '1.3' }, 'a pinned version stays; no game-id on the entry: the row’s')
})

test('an elite or weak adjustment is that template, in the creature’s own edition', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, adjustment: 'elite' }
  const { steps } = oldRowRecord({ monster, base: base(), templates: LISTED }).record
  assert.deepEqual(bare(steps), [{ kind: 'template', params: { game_id: 'T:elite', version: '1.0', name: 'Elite' } }])
  assert.match(steps[0].id, /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/)
  assert.deepEqual([steps[0].on, steps[0].v], [true, 1])
  assert.throws(() => oldRowRecord({ monster, base: base(), templates: [] }), /elite template/)
  const WEAK = { ...ELITE, game_id: 'T:weak', name: 'Weak' }
  const weak = oldRowRecord({ monster: { ...monster, adjustment: 'weak' }, base: base(), templates: [ELITE, WEAK] })
  assert.equal(weak.record.steps[0].params.game_id, 'T:weak')
})

test('tweaks are bonus steps after the templates, and the engine applies them', () => {
  const monster = { ref: overrides({ tweaks: [{ stat: 'ac', delta: 2 }, { stat: 'Reflex', delta: -1 }, { stat: 'Stealth', delta: '3' }, { stat: 'Perception', delta: 0 }] }) }
  const { steps } = oldRowRecord({ monster, base: base() }).record
  assert.deepEqual(steps.map((s) => s.params), [
    { target: '/stat_block/defense/ac/value', name: 'AC', amount: 2, on: 'value' },
    { target: '/stat_block/defense/saves/ref/value', name: 'Reflex', amount: -1, on: 'value' },
    { target: '/stat_block/statistics/skills/@base.stealth.0/value', name: 'Stealth', amount: 3, on: 'value' },
  ])
  const after = steps.reduce((c, s) => apply(c, s).creature, tag(base(), 'base')).stat_block
  assert.deepEqual([after.defense.ac.value, after.defense.saves.ref.value, after.statistics.skills[1].value], [18, 6, 8])
})

test('a tweak to a skill a template added finds it there; one nobody has waits', () => {
  const org = base()
  org.stat_block.statistics.skills.push({ name: 'Union Lore', value: 9 })
  const r = overrides({ tweaks: [{ stat: 'Union Lore', delta: 1 }, { stat: 'Thievery', delta: 1 }, { stat: 'Stealth', delta: 1 }] })
  r.modifications.unshift({ template_game_id: 'T:org', template_name: 'Union Organizer' })
  const stack = [{ template: { game_id: 'T:org', name: 'Union Organizer' }, creature: org, templateData: { schema_version: 1.0 } }]
  const { steps } = oldRowRecord({ monster: { ref: r }, base: base(), stack }).record
  assert.deepEqual(steps[0].params, { game_id: 'T:org', version: '1.0', name: 'Union Organizer' })
  assert.equal(steps[1].params.target, `/stat_block/statistics/skills/@${steps[0].id}.union-lore.0/value`)
  assert.equal(steps[2].params.target, '/stat_block/statistics/skills/@base.thievery.0/value')
  assert.equal(apply(tag(base(), 'base'), steps[2]).status, 'waiting')
  assert.equal(steps[3].params.target, '/stat_block/statistics/skills/@base.stealth.0/value', 'in both layers: the id it got first')
  assert.throws(() => oldRowRecord({ monster: { ref: r }, base: base(), stack: [{ ...stack[0], template: ELITE }] }), /haven’t loaded/)
  assert.throws(() => oldRowRecord({ monster: { ref: r }, base: base(), stack: [] }), /haven’t loaded/)
  assert.throws(() => oldRowRecord({ monster: { ref: r }, base: base(), stack: [{ ...stack[0], templateData: null }] }), /Union Organizer template/)
})

test('a legacy alignment becomes the Lab’s step; other text and remastered rows keep it', () => {
  const of = (alignment, edition) => {
    const { record, overrides: rest } = oldRowRecord({ monster: { ref: overrides({ alignment, pronouns: 'she/her' }) }, base: base(edition) })
    return [record.steps.map((s) => s.params), rest]
  }
  const step = (now, value) => [{ target: '/stat_block/creature_type/alignment', name: 'alignment', was: 'CE', now, value }]
  const kept = (alignment) => ({ pronouns: 'she/her', alignment, initiative: '' })
  assert.deepEqual(of('ng'), [step('NG', 'Neutral Good'), kept('')])
  assert.deepEqual(of('None'), [step('none', ''), kept('')])
  assert.deepEqual(of('Chaotic Evil'), [[], kept('')], 'what it already is')
  assert.deepEqual(of(''), [[], kept('')], 'not set')
  assert.deepEqual(of('CE (was LG)'), [[], kept('CE (was LG)')])
  assert.deepEqual(of('NG', 'remastered'), [[], kept('NG')])
})

test('the alignment it changes from is the one after the templates, or the Lab row’s own', () => {
  const good = base()
  good.stat_block.creature_type.traits = [trait('Lawful'), trait('Good')]
  const was = (args) => oldRowRecord({ base: base(), ...args }).record.steps.find((s) => s.kind === 'set').params.was
  const r = overrides({ alignment: 'N' })
  const templated = { ...r, modifications: [{ template_game_id: 'T:holy', template_name: 'Holy' }, ...r.modifications] }
  assert.equal(was({ monster: { ref: templated }, stack: [{ template: { game_id: 'T:holy', name: 'Holy' }, creature: good, templateData: { schema_version: 1.0 } }] }), 'LG')
  const s = { kind: 'level', id: 'L', v: 1, params: { by: 1, mode: 'keep' } }
  const lab = { base: { game_id: 'md5', version: '1.4' }, modifications: [s, ...r.modifications], json: good }
  assert.equal(was({ monster: { ref: lab } }), 'LG')
  assert.equal(oldRowRecord({ monster: { ref: lab }, base: base() }).record.name, 'Goblin Warrior', 'no name Mod: the book’s')
})

test('a Monster Lab row keeps its steps, version and name', () => {
  const s = { kind: 'bonus', id: '01MANBKYCGM6P6DN30KSE7FKXQ', v: 1, params: { target: '/stat_block/statistics/dex', amount: 3, on: 'value' } }
  const named = { kind: 'set', id: 'C', v: 1, params: { target: '/name', value: 'Grub' } }
  const r = { base: { game_id: 'md5', version: '1.3' }, modifications: [s, named, { instance_overrides: { initiative: 'Stealth +9' } }], json: base() }
  assert.deepEqual(oldRowRecord({ monster: { ref: r }, base: base() }), {
    record: { name: 'Grub', base: { game_id: 'md5', version: '1.3' }, steps: [{ ...s, on: true }] },
    overrides: { pronouns: '', alignment: '', initiative: 'Stealth +9' },
  })
})

test('j9bbm: a Monster Lab row’s record has its authors’ credits; another row’s has none', () => {
  const lab_credits = [{ title: 'Grub', author: 'Ann', year: 2026 }]
  const s = { kind: 'level', id: 'L', v: 1, params: { by: 1, mode: 'keep' } }
  const record = (json, modifications = [s]) => oldRowRecord({ monster: { ref: { base: { game_id: 'md5' }, modifications, json } }, base: base() }).record
  assert.deepEqual(record({ ...base(), lab_credits }).credits, lab_credits)
  assert.equal('credits' in record({ ...base(), lab_credits: [] }), false)
  assert.equal('credits' in record(base()), false)
})

test('a creature with no catalog entry has no record; one that hasn’t loaded is an error', () => {
  assert.throws(() => oldRowRecord({ monster: { ref: { game_id: 'g' } }, base: null }), /hasn’t loaded/)
  assert.equal(oldRowRecord({ monster: { ref: { json: { name: 'Custom' } } }, base: null }), null)
})
