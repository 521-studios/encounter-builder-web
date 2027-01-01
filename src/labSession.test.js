import { test } from 'node:test'
import assert from 'node:assert/strict'
import { labSession } from './labSession.js'

const json = { name: 'Goblin Warrior', stat_block: {} }
const bonus = (amount, id = 'A') => ({ id, on: true, v: 1, kind: 'bonus', params: { target: '/x', amount } })
const value = { name: 'Goblin Warrior', base: { game_id: 'gob', version: '1.4' }, steps: [] }
const report = (steps, more) => ({ ...value, steps, json: { ...json, n: steps.length }, ref: steps.length ? { base: value.base, modifications: steps.map(({ on, ...s }) => s), json: { ...json, n: steps.length } } : value.base, ...more }) // eslint-disable-line no-unused-vars

// A row and its server: saves wait for settle(), which refuses them if given an error.
function setup(opts = {}) {
  let row = { count: 2, ref: { game_id: 'gob' }, adjustment: 'none', nickname: 'Bob', ...opts.monster }
  const waiting = []
  let held = 0
  let stalls = 0
  const session = labSession({
    monster: row, value, rest: {}, snapshot: json, ...opts,
    update: (fn) => {
      row = fn(row)
      return new Promise((resolve, reject) => waiting.push({ resolve, reject }))
    },
    hold: () => { held++; return Object.assign(() => held--, { stall: () => stalls++ }) },
  })
  const settle = async (e) => { waiting.splice(0).forEach((w) => (e ? w.reject(e) : w.resolve())); await new Promise((r) => setTimeout(r)) }
  return { session, settle, row: () => row, held: () => held, stalls: () => stalls, waiting }
}

test('a pending report is only counted as unsaved; the finished one is stored with its record', async () => {
  const s = setup({ monster: { adjustment: 'elite' } })
  const before = s.row()
  await s.session.onChange({ ...value, steps: [bonus(1)], pending: true })
  assert.equal(s.row(), before)
  assert.equal(s.held(), 1)
  s.session.onChange(report([bonus(1)]))
  assert.equal(s.held(), 0, 'the store has it now')
  assert.deepEqual(s.row().lab_record, { ...value, steps: [bonus(1)] }, 'no json in the record')
  assert.equal(s.row().ref.json.n, 1)
  assert.equal(s.row().adjustment, 'none')
  assert.equal(s.row().nickname, 'Bob')
})

test('undoing everything puts the original row back, not a converted copy', async () => {
  const old = { base: { game_id: 'gob' }, modifications: [{ template_game_id: 'e', template_name: 'Elite' }], json }
  const opened = { ...value, steps: [{ ...bonus(9, 'T'), kind: 'template' }] }
  const s = setup({ monster: { ref: old }, value: opened })
  s.session.onChange(report([...opened.steps, bonus(1)]))
  assert.notDeepEqual(s.row().ref, old)
  s.session.onChange(report([{ ...opened.steps[0], id: 'other', params: { amount: 9, target: '/x' } }]))
  assert.deepEqual(s.row().ref, old)
  assert.equal('lab_record' in s.row(), false)
})

test('back to the published creature stores its plain ref, and no record', () => {
  const s = setup({ value: { ...value, steps: [bonus(1)] } })
  s.session.onChange(report([]))
  assert.deepEqual(s.row().ref, value.base)
  assert.equal('lab_record' in s.row(), false)
})

test('a refused save puts back what last landed, tells the editor, and ignores saves from before', async () => {
  const s = setup()
  s.session.onChange(report([bonus(1)]))
  await s.settle()
  const good = s.row()
  const b = s.session.onChange(report([bonus(1), bonus(2, 'B')]))
  const c = s.session.onChange(report([bonus(1), bonus(2, 'B'), bonus(3, 'C')]))
  const [first, second] = [assert.rejects(b, /too big/), c]
  s.waiting[0].reject(new Error('too big'))
  await first
  assert.deepEqual(s.row(), good)
  s.waiting[1].resolve() // only the restored row was saved
  await second
  const d = s.session.onChange(report([bonus(4, 'D')]))
  s.waiting.at(-1).reject(new Error('too big'))
  await assert.rejects(d)
  assert.deepEqual(s.row(), good)
})

test('pronouns stay beside the Lab’s changes, and change an untouched row without a record', () => {
  const s = setup()
  s.session.setIdentity({ pronouns: 'she/her' })
  assert.deepEqual(s.row().ref, { base: { game_id: 'gob' }, modifications: [{ instance_overrides: { pronouns: 'she/her' } }], json })
  assert.equal('lab_record' in s.row(), false)
  s.session.onChange(report([bonus(1)]))
  assert.deepEqual(s.row().ref.modifications.map((m) => m.kind || m.instance_overrides), ['bonus', { pronouns: 'she/her' }])
  s.session.onChange(report([]))
  assert.deepEqual(s.row().ref.modifications, [{ instance_overrides: { pronouns: 'she/her' } }], 'undo leaves them')
  s.session.setIdentity({ pronouns: '' })
  assert.deepEqual(s.row().ref, { game_id: 'gob' })
})

test('pronouns on an old elite row turn its adjustment into the template it means', () => {
  const s = setup({ monster: { adjustment: 'elite' }, snapshot: { ...json, name: 'Elite' }, adjusted: { game_id: 'e', name: 'Elite' }, value: { ...value, steps: [bonus(1)] } })
  s.session.setIdentity({ pronouns: 'he/him' })
  assert.equal(s.row().adjustment, 'none')
  assert.deepEqual(s.row().ref.modifications, [{ template_game_id: 'e', template_name: 'Elite' }, { instance_overrides: { pronouns: 'he/him' } }])
  assert.equal(s.row().ref.json.name, 'Elite')
})

test('two pending reports are one hold, and the editor going back by itself ends it', () => {
  const s = setup()
  s.session.onChange({ ...value, pending: true })
  s.session.onChange({ ...value, pending: true })
  assert.equal(s.stalls(), 0)
  s.session.onChange({ ...value, pending: true, failing: 'offline' })
  assert.equal(s.held(), 1)
  assert.equal(s.stalls(), 1)
  s.session.onRefused()
  assert.equal(s.held(), 0)
})

test('refused pronouns go back in the fields too', async () => {
  let undone
  const s = setup({ rest: { pronouns: 'he/him' }, onUndone: () => (undone = s.session.identity()) })
  s.session.setIdentity({ pronouns: 'x'.repeat(9) })
  await s.settle(new Error('too big'))
  assert.deepEqual(undone, { pronouns: 'he/him' })
})

// 6rxs.5
test('a homebrew creature with no changes left is the GM’s own again, with a new name if it got one', () => {
  const own = { name: 'Hag', stat_block: { name: 'Hag' } }
  const base = { json: { ...own, edition: 'legacy' } }
  const s = setup({ own, monster: { ref: { json: { name: 'Elite Hag' } }, lab_record: {} }, value: { name: 'Hag', base, steps: [bonus(1)] } })
  const told = (name, steps) => s.session.onChange({ name, base, steps, ref: { json: base.json }, json: base.json })
  told('Hag', [])
  assert.deepEqual([s.row().ref, s.row().lab_record], [{ json: own }, undefined])
  told('Meg', [])
  assert.deepEqual([s.row().ref, s.row().lab_record], [{ json: { name: 'Meg', stat_block: { name: 'Meg' } } }, undefined])
  told('Hag', [bonus(2)])
  assert.deepEqual(s.row().lab_record.base, { json: own })
})

test('j9bbm: the authors’ credits stay in the record through each change', () => {
  const credits = [{ title: 'Grub', author: 'Ann', year: 2026 }]
  const s = setup({ value: { ...value, credits } })
  s.session.onChange(report([bonus(1)], { credits }))
  assert.deepEqual(s.row().lab_record, { ...value, steps: [bonus(1)], credits })
})

test('tnuen: a switch to the other edition is a change, and switching back undoes it', () => {
  const s = setup()
  const before = s.row()
  const other = { game_id: 'gob-remastered', version: '1.4' }
  s.session.onChange(report([], { base: other, ref: other }))
  assert.deepEqual(s.row().ref, other)
  s.session.onChange(report([]))
  assert.deepEqual(s.row(), before)
})
