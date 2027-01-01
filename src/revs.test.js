import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { store, resetStore, resetFlush, registerContext } from './store/store.js'
import { buildInput, fromInput, keyed } from './model.js'
import { MERGED } from './revs.js'

const realFetch = globalThis.fetch
afterEach(() => { resetFlush(); resetStore(); globalThis.fetch = realFetch })

const text = (id, body) => ({ id, type: 'markdown', markdown: { title: '', body } })
// A server that keeps one room and checks revs as the API does; `lose` drops the next answer.
function server(room) {
  const s = { room: { ...room, rev: 'r0' }, n: 0, puts: [], lose: false, loseRun: false, play: {}, states: {} }
  const save = (body) => { s.room = { ...s.room, ...body, rev: `r${++s.n}` } }
  s.theySave = save
  globalThis.fetch = async (url, { method, body }) => {
    const run = url.includes('/runs/')
    const withState = (c) => (s.states[c.id] ? { ...c, treasure: { ...c.treasure, state: s.states[c.id] } } : c)
    const view = () => ({ ...s.room, ...(run ? { run_id: 'r', ...s.play, content: s.room.content?.map(withState) } : { module_id: 'm' }) })
    const answer = (o, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(o) })
    if (method === 'GET') return answer(/encounters$/.test(url) ? [view()] : view())
    const { rev, ...rest } = JSON.parse(body)
    s.puts.push({ run, rev, ...rest })
    if (rev && rev !== s.room.rev) return answer({ error: 'someone else', current: view() }, 409)
    if (run && s.loseRun) { s.loseRun = false; throw new TypeError('Failed to fetch') }
    if (run) s.play = { status: rest.status, variant: rest.variant, resolutions: rest.resolutions }
    else { const { status, variant, resolutions, found, rolled, points, closeout_notes, ...authored } = rest; save(authored) } // eslint-disable-line no-unused-vars
    // As the API does: it fills in what a treasure row leaves out, and a run keeps its state.
    if (run) rest.content.forEach((c) => { if (c.treasure) s.states[c.id] = c.treasure.state || 'intact' })
    s.room.content?.forEach((c) => { if (c.treasure) c.treasure = { ...c.treasure, state: undefined, sale_class: c.treasure.sale_class || 'normal' } })
    if (s.lose) { s.lose = false; throw new TypeError('Failed to fetch') }
    return answer(view())
  }
  return s
}
const room = { id: 'e1', name: 'Hall', notes: '', content: [text('a', 'a'), text('b', 'b')] }
const open = async (cid = 'm') => keyed(await store.encounters.get(cid, 'e1'))
async function save(cid, rec) {
  let saved, error
  store.encounters.edit(cid, 'e1', rec, { onSaved: (s) => { saved = s }, onError: (e) => { error = e } })
  await store.encounters.flush(cid, 'e1')
  return { saved, error }
}

test('65f2k: each save sends the version it started from, and the next one starts from the last', async () => {
  const s = server(room)
  const rec = await open()
  await save('m', { ...rec, name: 'One' })
  await store.encounters.list('m') // the sidebar's re-read doesn't change what the page started from
  const { saved } = await save('m', { ...rec, name: 'Two' })
  assert.deepEqual(s.puts.map((p) => p.rev), ['r0', 'r1'])
  assert.equal(saved[MERGED], undefined)
})

test("65f2k: someone else's save meanwhile is merged, and what couldn't go in comes back", async () => {
  const s = server(room)
  const rec = await open()
  s.theySave({ notes: 'theirs', content: [text('a', 'their a'), text('b', 'b'), text('c', 'new')] })
  await store.encounters.list('m')
  const { saved, error } = await save('m', { ...rec, name: 'Mine', content: [text('a', 'my a'), text('b', 'my b')] })
  assert.equal(error, undefined)
  assert.deepEqual([s.room.name, s.room.notes, s.room.content.map((c) => c.markdown.body)], ['Mine', 'theirs', ['their a', 'my b', 'new']])
  assert.deepEqual(saved[MERGED].lost, [{ path: ['content', 'a', 'markdown', 'body'], mine: 'my a', saved: 'their a' }])
})

test("65f2k: in a run, the merge keeps the run's own play state", async () => {
  registerContext('r', { moduleId: 'm', runId: 'r' })
  const s = server(room)
  s.play = { status: 'executing', variant: 'v1' }
  const rec = await open('r')
  s.theySave({ notes: 'theirs' })
  const { saved, error } = await save('r', { ...rec, name: 'Mine' })
  assert.equal(error, undefined)
  assert.deepEqual([s.room.name, s.room.notes, s.play.status, s.play.variant], ['Mine', 'theirs', 'executing', 'v1'])
  assert.deepEqual(saved[MERGED].lost, [])
})

// The page never took their change in (a list's copy, or typing at that moment): saving it again
// mustn't undo it.
test("65f2k: a page that hasn't taken in someone else's changes doesn't undo them", async () => {
  const s = server(room)
  const rec = await open()
  s.theySave({ notes: 'theirs' })
  await save('m', { ...rec, name: 'One' })
  const { saved } = await save('m', { ...rec, name: 'Two' })
  assert.deepEqual([s.room.name, s.room.notes, saved[MERGED].lost], ['Two', 'theirs', []])
})

test("65f2k: two copies of one answer don't undo each other", async () => {
  const s = server(room)
  const [listed] = await store.encounters.list('m')
  const rec = await open() // the same answer, from the cache
  await save('m', { ...rec, name: 'Edited' })
  await store.encounters.update('m', 'e1', { ...buildInput(keyed(listed)), chapter_id: 'c2' }, { from: listed })
  assert.deepEqual([s.room.name, s.room.chapter_id], ['Edited', 'c2'])
  await save('m', { ...rec, name: 'Edited', notes: 'more' })
  assert.deepEqual([s.room.chapter_id, s.room.notes], ['c2', 'more'])
})

test('65f2k: a lost answer, and a run save that half lands, leave nothing undone and blame no one', async () => {
  registerContext('r', { moduleId: 'm', runId: 'r' })
  const error = console.error
  console.error = () => {}
  try {
    for (const [cid, fail] of [['m', 'lose'], ['r', 'loseRun']]) {
      resetStore()
      const s = server(room)
      const rec = await open(cid)
      s.theySave({ notes: 'theirs' })
      s[fail] = true
      assert.ok((await save(cid, { ...rec, name: 'abc' })).error)
      const { saved } = await save(cid, { ...rec, name: 'abcdef' })
      assert.deepEqual([s.room.name, s.room.notes, saved[MERGED].lost], ['abcdef', 'theirs', []], cid)
    }
  } finally {
    console.error = error
  }
})

test('65f2k: a lost answer, then no connection, then a save: still no one else', async () => {
  const s = server(room)
  const rec = await open()
  const error = console.error
  console.error = () => {}
  try {
    s.lose = true
    assert.ok((await save('m', { ...rec, name: 'ab' })).error)
    const online = globalThis.fetch
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
    assert.ok((await save('m', { ...rec, name: 'abc' })).error)
    globalThis.fetch = online
  } finally {
    console.error = error
  }
  const { saved } = await save('m', { ...rec, name: 'abcd' })
  assert.deepEqual([s.room.name, saved[MERGED]], ['abcd', undefined])
})

test("65f2k: a save of ours whose answer was lost isn't someone else's change", async () => {
  const s = server(room)
  const error = console.error
  console.error = () => {}
  try {
    const rec = await open()
    s.lose = true
    assert.ok((await save('m', { ...rec, name: 'One' })).error)
    const { saved } = await save('m', { ...rec, name: 'Two' })
    assert.deepEqual([s.room.name, saved[MERGED]], ['Two', undefined])
  } finally {
    console.error = error
  }
})

// Rooms from before every row had an id: the merge goes by row id, so each reading must give the same ones.
const mon = { ref: { json: { name: 'Hag', level: 2 } }, count: 1, loadout: [{ ref: { json: { name: 'Axe' } }, qty: 1 }] }
const cup = { ref: { json: { name: 'Cup' } }, qty: 1 }
const OLD = {
  arrays: { description: 'Dark.', monsters: [mon, mon], hazards: [mon], afflictions: [mon], skill_checks: [{ skill: 'Arcana', dc: 15 }], challenge_blocks: [{ title: 'T', body: 'B' }],
    treasure: [cup, { ...cup, pool_id: 'p' }], treasure_pools: [{ id: 'p', name: 'Chest', description: 'Locked' }], currency: { gp: 5 }, xp_awards: [{ xp: 10 }], rewards: [{ name: 'Fame' }] },
  challenges: { challenges: [{ type: 'monster', monster: mon }, { id: 'c1', type: 'markdown', markdown: { title: '', body: 'x' } }], treasure: [cup] },
  'content without ids': { content: [{ type: 'treasure', treasure: cup }, { type: 'coin', coin: { gp: 5 } }, text('a', 'a')] },
}
for (const [kind, old] of Object.entries(OLD)) {
  for (const cid of ['m', 'r']) {
    test(`65f2k: one person's saves of an old room (${kind}, ${cid}) keep its rows as they are`, async () => {
      if (cid === 'r') registerContext('r', { moduleId: 'm', runId: 'r' })
      const s = server({ id: 'e1', name: 'Hall', notes: '', ...old })
      const rows = (r) => buildInput(keyed(r)).content
      const before = rows(s.room)
      const ids = before.map((c) => c.id)
      assert.equal(new Set(ids).size, ids.length)
      assert.ok(ids.every((id) => !/[:/]/.test(id)))
      const rec = await open(cid)
      for (const name of ['One', 'Two']) {
        await store.encounters.list(cid)
        const { saved, error } = await save(cid, { ...rec, name })
        assert.equal(error, undefined)
        assert.equal(saved[MERGED], undefined, 'nobody else was here')
      }
      assert.equal(s.room.name, 'Two')
      assert.equal(s.puts.some((p) => p.run), cid === 'r')
      const plain = (r) => rows(r).map(({ treasure: { state, sale_class, ...treasure } = {}, ...c }) => ({ ...c, treasure })) // eslint-disable-line no-unused-vars
      assert.deepEqual(plain(s.room), plain({ id: 'e1', content: before }))
    })
  }
}

test('65f2k: two people changing an old room at once keep one set of its rows', async () => {
  const s = server({ id: 'e1', name: 'Hall', notes: '', ...OLD['content without ids'] })
  const [mine, theirs] = [await open(), await open()]
  await save('m', { ...theirs, content: theirs.content.map((c) => (c.id === 'a' ? text('a', 'theirs') : c)) })
  const { error } = await save('m', { ...mine, content: mine.content.filter((c) => c.type !== 'coin') })
  assert.equal(error, undefined)
  assert.deepEqual(s.room.content.map((c) => c.type), ['treasure', 'markdown'])
  assert.equal(s.room.content[1].markdown.body, 'theirs')
})

test('65f2k: a row without an id never takes the id of one that has it', () => {
  const read = () => keyed({ id: 'e1', content: [text('', 'new'), text('e1-row-0', 'old')] }).content.map((c) => c.id)
  assert.equal(new Set(read()).size, 2)
  assert.deepEqual(read(), read())
})

test('65f2k: what the API fills in on a new row is no one else\'s change, and a deleted new row stays deleted', async () => {
  const s = server(room)
  const rec = await open()
  const line = { id: 't', type: 'treasure', treasure: { ref: { json: { name: 'Cup' } }, qty: 1 } }
  const added = { ...rec, content: [...rec.content, line] }
  assert.equal((await save('m', added)).saved[MERGED], undefined)
  const { saved } = await save('m', { ...added, name: 'Two' })
  assert.equal(saved[MERGED], undefined)
  assert.equal(s.puts.at(-1).content.at(-1).treasure.sale_class, 'normal', 'the save keeps it')
  assert.equal((await save('m', { ...added, name: 'Three' })).saved[MERGED], undefined)
  assert.equal((await save('m', { ...rec, name: 'Four' })).saved[MERGED], undefined)
  assert.deepEqual(s.room.content.map((c) => c.id), ['a', 'b'])
})

test('65f2k: a merge into a row keeps the item whose runes are still being added', () => {
  const line = { id: 't', type: 'treasure', treasure: { ref: { game_id: 'pick' }, variant: '', qty: 1, _compose: [{ name: 'Striking' }] } }
  const cur = keyed({ id: 'e1', content: [line] })
  const body = buildInput(cur) // its ref is left blank until they're on
  const put = (treasure) => fromInput(cur, { ...body, content: [{ ...body.content[0], treasure: { ...body.content[0].treasure, ...treasure } }] }).content[0].treasure
  assert.deepEqual(put({ line_id: 't' }), { ...cur.content[0].treasure, line_id: 't' })
  const other = put({ ref: { game_id: 'axe' } })
  assert.deepEqual([other.ref.game_id, other._compose], ['axe', undefined], 'someone else picked another item')
})

// hsna2: a row whose item is still being added isn't in the save body, so a list on the page is longer than in it.
test('hsna2: a merge into a creature or table keeps the item still being added to it', () => {
  const sword = { ref: { game_id: 'sword' }, qty: 1 }
  const adding = { ref: { game_id: 'axe' }, qty: 1, _compose: [{ name: 'Striking' }] }
  const creature = (loadout) => ({ id: 'm', type: 'monster', monster: { ref: { game_id: 'orc' }, count: 1, nickname: 'Ann', loadout } })
  const merge = (row, change) => {
    const cur = keyed({ id: 'e1', content: [row] })
    const body = buildInput(cur)
    const theirs = change(structuredClone(body.content[0]))
    return [cur.content[0], fromInput(cur, { ...body, content: [theirs] }, { content: [theirs] }).content[0]]
  }
  const names = (r) => r.monster.loadout.map((l) => [l.ref.game_id, l.qty, Boolean(l._compose)])
  let [was, now] = merge(creature([adding]), (r) => ({ ...r, monster: { ...r.monster, nickname: 'Bea' } }))
  assert.deepEqual([now.monster.nickname, names(now)], ['Bea', [['axe', 1, true]]])
  assert.equal(now.monster.loadout[0]._key, was.monster.loadout[0]._key, 'what answers late finds its row by key')
  ;[, now] = merge(creature([adding, sword]), (r) => ({ ...r, monster: { ...r.monster, loadout: [{ ...r.monster.loadout[0], qty: 3 }] } }))
  assert.deepEqual(names(now), [['axe', 1, true], ['sword', 3, false]])
  ;[, now] = merge(creature([sword, adding]), (r) => ({ ...r, monster: { ...r.monster, loadout: undefined } }))
  assert.deepEqual(names(now), [['axe', 1, true]], 'they removed the sword')

  const table = { id: 't', type: 'table', table: { die: 'd6', rows: [{ min: 1, max: 2, text: 'x', treasure: adding }, { min: 3, max: 4, text: 'rat' }] } }
  const row = { min: 5, max: 6, text: 'theirs' }
  ;[was, now] = merge(table, (r) => ({ ...r, table: { ...r.table, rows: [...r.table.rows, row] } }))
  assert.deepEqual(now.table.rows.map((r) => [r.text, Boolean(r.treasure?._compose)]), [['x', true], ['rat', false], ['theirs', false]])
  assert.equal(now.table.rows[0]._key, was.table.rows[0]._key)
  ;[, now] = merge(table, (r) => ({ ...r, table: { ...r.table, rows: r.table.rows.slice(1) } }))
  assert.deepEqual(now.table.rows.map((r) => r.text), ['rat'], 'they removed the row')
})

test('65f2k: what I choose for a field the API had filled in is what gets saved', async () => {
  registerContext('r', { moduleId: 'm', runId: 'r' })
  const line = (state) => ({ id: 't', type: 'treasure', treasure: { ref: { json: { name: 'Cup' } }, qty: 1, ...(state && { state }) } })
  const s = server({ ...room, content: [line()] })
  const rec = await open('r')
  await save('r', { ...rec, status: 'complete' })
  assert.equal(s.states.t, 'intact')
  for (const state of ['consumed', 'destroyed', 'intact']) {
    const { saved } = await save('r', { ...rec, status: 'complete', content: [line(state)] })
    assert.equal(s.states.t, state)
    assert.equal(saved[MERGED], undefined)
  }
})
