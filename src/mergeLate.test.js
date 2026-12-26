import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeLate } from './mergeLate.js'

const item = (id, more = {}) => ({ ref: { game_id: id }, qty: 1, ...more })
const runed = (id) => ({ base: { game_id: id }, modifications: [{ effect_name: 'Mending' }] })

test('mergeLate: only what the edit changed goes in; a field changed since stays', () => {
  const was = { ...item('a'), note: 'x' }
  assert.deepEqual(mergeLate(was, { ...was, ref: runed('a') }, { ...was, qty: 5, _key: 'new' }), { ref: runed('a'), qty: 5, note: 'x', _key: 'new' })
  assert.deepEqual(mergeLate(was, { ...was, qty: 2, note: 'y' }, { ...was, qty: 5 }), { ...item('a'), qty: 5, note: 'y' })
  assert.equal(mergeLate('x', 'y', 'x'), 'y')
})

test('mergeLate: a ref goes in whole, and not onto an item changed since', () => {
  const was = item('a')
  const next = { ...was, ref: runed('a') }
  assert.deepEqual(mergeLate(was, next, item('b')), item('b'))
  assert.deepEqual(mergeLate(was, next, { ...was, ref: { ...runed('a'), price_cp: 3 } }).ref.price_cp, 3)
})

test('mergeLate: a list row is found by key, else by what it says, else by its place', () => {
  const k = (_key, id, more) => ({ _key, ...item(id, more) })
  const was = [k(1, 'a'), k(2, 'a'), k(3, 'c')]
  const next = [was[0], { ...was[1], ref: runed('a') }, was[2]]
  assert.deepEqual(mergeLate(was, next, [k(3, 'c'), k(2, 'a', { qty: 4 })]), [k(3, 'c'), { ...k(2, 'a', { qty: 4 }), ref: runed('a') }])
  assert.deepEqual(mergeLate(was, next, [k(1, 'a'), k(3, 'c')]), [k(1, 'a'), k(3, 'c')], 'removed: not onto its twin')
  assert.deepEqual(mergeLate(was, next, [k(1, 'a'), k(4, 'a')]), [k(1, 'a'), k(4, 'a')], 'removed: not onto a new one like it')
  const row = (text, id) => ({ text, treasure: item(id) })
  const w = [row('1', 'a'), row('2', 'b')]
  const n = [w[0], { ...w[1], treasure: { ...w[1].treasure, ref: runed('b') } }]
  const texts = (rows) => rows.map((r) => [r.text, Boolean(r.treasure?.ref.modifications)])
  assert.deepEqual(texts(mergeLate(w, n, [w[1]])), [['2', true]], 'the row above removed')
  const twins = [row('1', 'a'), row('2', 'a')]
  const late = [{ ...twins[0], treasure: { qty: 1, ref: runed('a') } }, twins[1]]
  assert.deepEqual(texts(mergeLate(twins, late, [twins[1]])), [['2', false]], 'removed: not onto the next row')
  assert.deepEqual(texts(mergeLate(twins, [twins[0], { ...late[0], text: '2' }], [row('0', 'b'), twins[0]])), [['0', false], ['1', false]], 'its place taken by another')
  assert.deepEqual(texts(mergeLate([twins[0], twins[0]], [twins[0], late[0]], [twins[0], twins[0]])), [['1', false], ['1', true]], 'two alike')
  assert.deepEqual(texts(mergeLate(w, n, [w[0], row('2!', 'b')])), [['1', false], ['2!', true]], 'its text changed')
  assert.deepEqual(texts(mergeLate(w, n, [w[0]])), [['1', false]], 'removed')
  assert.deepEqual(texts(mergeLate(twins, late, [row('2!', 'a')])), [['2!', false]], 'removed, and the next row edited')
  assert.deepEqual(texts(mergeLate(w, n, [w[0], { text: '2' }])), [['1', false], ['2', false]], 'made text only')
  const reopened = [k(8, 'a', { qty: 2 }), k(9, 'c')]
  assert.deepEqual(mergeLate([k(1, 'a'), k(3, 'c')], [{ ...k(1, 'a'), ref: runed('a') }, k(3, 'c')], reopened)[0], { ...k(8, 'a', { qty: 2 }), ref: runed('a') }, 'new keys')
  const two = [k(1, 'c'), k(2, 'a')]
  assert.deepEqual(mergeLate(two, [two[0], { ...two[1], ref: runed('a') }], [k(9, 'a')]), [{ ...k(9, 'a'), ref: runed('a') }], 'new keys, and the one above removed')
  assert.deepEqual(mergeLate(two, [...two, k(3, 'b')], [k(1, 'c')]), [k(1, 'c')], 'a row added late to a list changed since: the list stays')
  assert.deepEqual(mergeLate(two, [two[1]], [k(1, 'c', { qty: 2 }), k(2, 'a')]), [k(1, 'c', { qty: 2 }), k(2, 'a')], 'or removed')
})

test('mergeLate: a field the API left out counts as empty', () => {
  const was = { ...item('a'), variant: '' }
  assert.deepEqual(mergeLate(was, { ...was, variant: 'v' }, item('a')), { ...item('a'), variant: 'v' })
})
