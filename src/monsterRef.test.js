import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildMonsterRef, labRefWithOverrides } from './monsterRef.js'

test('an empty stack yields a pristine ref', () => {
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, []), { game_id: 'Monsters:1' })
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, null), { game_id: 'Monsters:1' })
})

test('a non-empty stack yields a derived ref with base, modifications, and the last resolved json', () => {
  const stack = [
    { template: { game_id: 'T:elite', name: 'Elite' }, creature: { name: 'Elite Goblin' } },
    { template: { game_id: 'T:fire', name: 'Fire' }, creature: { name: 'Fire Elite Goblin' } },
  ]
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, stack), {
    base: { game_id: 'Monsters:1' },
    modifications: [
      { template_game_id: 'T:elite', template_name: 'Elite' },
      { template_game_id: 'T:fire', template_name: 'Fire' },
    ],
    json: { name: 'Fire Elite Goblin' }, // the LAST creature is the resolved snapshot
  })
})

test('instance overrides ride last, and an overrides-only ref snapshots the resolved creature', () => {
  const ov = { pronouns: 'she/her', tweaks: [] }
  const stack = [{ template: { game_id: 'T:elite', name: 'Elite' }, creature: { name: 'Elite Goblin' } }]
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, stack, ov, { name: 'tweaked' }), {
    base: { game_id: 'Monsters:1' },
    modifications: [{ template_game_id: 'T:elite', template_name: 'Elite' }, { instance_overrides: ov }],
    json: { name: 'tweaked' },
  })
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, [], ov, { name: 'Goblin' }), {
    base: { game_id: 'Monsters:1' },
    modifications: [{ instance_overrides: ov }],
    json: { name: 'Goblin' },
  })
  // blank overrides with no templates go back to pristine
  assert.deepEqual(buildMonsterRef({ game_id: 'Monsters:1' }, [], { pronouns: ' ', tweaks: [] }, { name: 'Goblin' }), { game_id: 'Monsters:1' })
})

// h1hn.36: a Lab creature keeps its Mods, base and json; only instance_overrides changes.
test('labRefWithOverrides adds, replaces and drops only the identity overrides', () => {
  const lab = { base: { game_id: 'g' }, modifications: [{ kind: 'template', id: '01L', v: 1, params: {} }], json: { name: 'Altered', lab: { id: 'c' } } }
  const one = labRefWithOverrides(lab, { pronouns: 'she/her', alignment: '', initiative: '', tweaks: [{ stat: 'AC', delta: 2 }] })
  assert.deepEqual(one, { ...lab, modifications: [...lab.modifications, { instance_overrides: { pronouns: 'she/her', alignment: '', initiative: '' } }] }, 'no stat tweaks on a Lab row')
  const two = labRefWithOverrides(one, { pronouns: '', alignment: 'CE', initiative: 'Stealth +9' })
  assert.deepEqual(two.modifications, [...lab.modifications, { instance_overrides: { pronouns: '', alignment: 'CE', initiative: 'Stealth +9' } }])
  assert.deepEqual(labRefWithOverrides(two, { pronouns: '', alignment: '', initiative: '' }), lab, 'cleared: back to the Lab ref')
  const scratch = { json: { name: 'Scratch', lab: { id: 'c' } } }
  assert.deepEqual(labRefWithOverrides(scratch, { pronouns: '' }), scratch)
})
