import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeSaves } from './mergeSaves.js'

const row = (id, body = id) => ({ id, type: 'markdown', markdown: { title: '', body } })
const ids = (v) => v.content.map((r) => r.id).join('')
const was = { name: 'Hall', notes: 'n', content: ['a', 'b', 'c'].map((id) => row(id)) }

test('mergeSaves: changes to different fields and rows both stay', () => {
  const mine = { ...was, name: 'Great hall', content: [row('a', 'my a'), row('b'), row('c')] }
  const saved = { ...was, notes: 'theirs', content: [row('a'), row('b'), row('c', 'their c')] }
  assert.deepEqual(mergeSaves(was, mine, saved), {
    value: { name: 'Great hall', notes: 'theirs', content: [row('a', 'my a'), row('b'), row('c', 'their c')] }, lost: [],
  })
})

test('mergeSaves: rows added and removed on both sides', () => {
  const mine = { ...was, content: [row('a'), row('x'), row('b')] } // added x, removed c
  const saved = { ...was, content: [row('y'), row('b'), row('c'), row('z')] } // added y and z, removed a
  const { value, lost } = mergeSaves(was, mine, saved)
  assert.deepEqual([[...ids(value)].sort().join(''), lost], ['bxyz', []])
  assert.ok(ids(value).indexOf('b') < ids(value).indexOf('z'))
})

test('mergeSaves: a row one person removed and the other edited stays, with the edit', () => {
  const gone = { ...was, content: [row('a'), row('c')] }
  const edited = { ...was, content: [row('a'), row('b', 'edited'), row('c')] }
  for (const [mine, saved] of [[gone, edited], [edited, gone]]) {
    const { value, lost } = mergeSaves(was, mine, saved)
    assert.deepEqual([value.content, lost], [edited.content, []])
  }
})

test('mergeSaves: moved rows keep the move, whoever made it', () => {
  const moved = { ...was, content: [row('c'), row('a'), row('b')] }
  const added = { ...was, content: [row('a'), row('b'), row('n'), row('c')] }
  assert.equal(ids(mergeSaves(was, moved, added).value), 'cabn')
  assert.equal(ids(mergeSaves(was, added, moved).value), 'cabn')
})

test('mergeSaves: the same field keeps the saved one and hands mine back', () => {
  const mine = { ...was, content: [row('a', 'mine'), row('b'), row('c')], repeats: 'daily' }
  const saved = { ...was, content: [row('a', 'theirs'), row('b'), row('c')] }
  const { value, lost } = mergeSaves(was, mine, saved)
  assert.equal(value.content[0].markdown.body, 'theirs')
  assert.equal(value.repeats, 'daily')
  assert.deepEqual(lost, [{ path: ['content', 'a', 'markdown', 'body'], mine: 'mine', saved: 'theirs' }])
})

test('mergeSaves: a cleared field stays cleared, and an item is never half of each', () => {
  const before = { party_level: 3, content: [{ id: 't', type: 'treasure', treasure: { qty: 1, ref: { game_id: 'g', runes: [] } } }] }
  const t = (qty, ref) => [{ id: 't', type: 'treasure', treasure: { qty, ref } }]
  const mine = { content: t(2, { game_id: 'g', runes: ['striking'] }) } // cleared the level
  const saved = { party_level: 3, content: t(1, { game_id: 'h', runes: [] }) }
  const { value, lost } = mergeSaves(before, mine, saved)
  assert.equal(value.party_level, undefined)
  assert.deepEqual(value.content, t(2, { game_id: 'h', runes: [] }))
  assert.deepEqual(lost.map((l) => l.path.at(-1)), ['ref'])
})

test('mergeSaves: a list with no ids is one field', () => {
  const mine = { ...was, exits: [{ label: 'my door' }] }, saved = { ...was, exits: [{ label: 'their door' }] }
  const { value, lost } = mergeSaves({ ...was, exits: [] }, mine, saved)
  assert.deepEqual([value.exits, lost.length], [saved.exits, 1])
})

test('mergeSaves: a save of mine whose answer never came is not someone else\'s change', () => {
  const failed = { ...was, name: 'One', content: [...was.content, row('x')] } // it got there, with their note
  const saved = { ...failed, notes: 'theirs' }
  const mine = { ...was, name: 'Two', content: was.content } // since then: renamed again, x removed again
  assert.deepEqual(mergeSaves(was, mine, saved, [failed]), { value: { ...was, name: 'Two', notes: 'theirs' }, lost: [] })
  assert.equal(mergeSaves(was, { ...was }, saved, [failed]).value.name, 'Hall', 'back to how it was')
})

test('mergeSaves: a picture keeps its own size', () => {
  const pic = (key, width) => ({ map_image: { key, width, height: 1 } })
  const { value, lost } = mergeSaves(pic('a', 1), pic('b', 2), pic('c', 1))
  assert.deepEqual([value, lost.length], [pic('c', 1), 1])
})

test('mergeSaves: rooms moved on the chapter map combine, and one place is never half of each', () => {
  const at = (x, y) => ({ x, y })
  const was = { map_positions: { a: at(1, 1), b: at(2, 2) } }
  const both = mergeSaves(was, { map_positions: { a: at(5, 1), b: at(2, 2) } }, { map_positions: { a: at(1, 1), b: at(9, 9) } })
  assert.deepEqual(both, { value: { map_positions: { a: at(5, 1), b: at(9, 9) } }, lost: [] })
  const clash = mergeSaves(was, { map_positions: { a: at(5, 1), b: at(2, 2) } }, { map_positions: { a: at(1, 7), b: at(2, 2) } })
  assert.deepEqual(clash.value.map_positions.a, at(1, 7))
  assert.deepEqual(clash.lost.map((c) => c.path), [['map_positions', 'a']])
})

test('tyqfx: a new row of mine, saved with its answer lost and then deleted, stays deleted', () => {
  const mine = { id: 't', type: 'treasure', treasure: { qty: 1, note: '' } }
  const stored = { ...mine, treasure: { qty: 1, state: 'intact', sale_class: 'normal' } }
  const run = (saved) => mergeSaves({ content: [] }, { content: [] }, { content: [saved] }, [{ content: [mine] }]).value.content
  assert.deepEqual(run(stored), [])
  assert.equal(run({ ...stored, treasure: { ...stored.treasure, qty: 3 } }).length, 1, 'someone else changed it since')
})

test('tyqfx: a new row of mine that someone has written in since stays, though I deleted it', () => {
  const note = (body) => ({ content: [{ id: 'n', type: 'markdown', markdown: { title: 'Door', ...(body && { body }) } }] })
  assert.deepEqual(mergeSaves({ content: [] }, { content: [] }, note('Theirs'), [note()]).value, note('Theirs'))
  assert.deepEqual(mergeSaves({ content: [] }, { content: [] }, note(), [note()]).value, { content: [] })
})

test('tyqfx: what the API fills in or leaves out of a new row is no one writing in it', () => {
  const row = (type, v) => ({ content: [{ id: 'n', type, [type]: v }] })
  const gone = (type, sent, saved) => assert.deepEqual(mergeSaves({ content: [] }, { content: [] }, row(type, saved), [row(type, sent)]).value, { content: [] })
  gone('treasure', { ref: { game_id: 'g' }, qty: 1, identify_dc: 0, masked: false }, { ref: { game_id: 'g' }, qty: 1, state: 'intact', sale_class: 'normal' })
  const none = row('treasure', { ref: { game_id: 'g' }, qty: 2, qty_moving: 0 })
  assert.deepEqual(mergeSaves({ content: [] }, { content: [] }, none, [row('treasure', { ref: { game_id: 'g' }, qty: 2 })]).value, none, 'someone said none of it moves')
  const rows = (monster, treasure) => ({ name: 'Woods', rows: [{ min: 1, max: 3, monster }, { min: 4, max: 6, treasure }] })
  gone('table', rows({ ref: { game_id: 'm' } }, { ref: { game_id: 'g' } }), rows({ ref: { game_id: 'm' }, adjustment: 'none' }, { ref: { game_id: 'g' }, line_id: 'L1', masked: false, state: 'intact', sale_class: 'normal' }))
  const elite = row('table', rows({ ref: { game_id: 'm' }, adjustment: 'elite' }, {}))
  assert.deepEqual(mergeSaves({ content: [] }, { content: [] }, elite, [row('table', rows({ ref: { game_id: 'm' } }, {}))]).value, elite)
})
