import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { render, cleanup } from '@testing-library/react'
import { fillEntryIds, forgetEntryIds, isUnclear } from './entryIds.js'
import { store, resetStore, registerContext, encKey, flushState } from './store/store.js'
import { resetLocalStore } from './store/localStore.js'
import { setAnon } from './api/anon.js'
import { errorMessage } from './api/errors.js'
import { EntryPending } from './components/CreatureCard.jsx'

// What the rules API knows: Servant is a monster and a spell, Barding an item and a trait,
// Spikes an item and a weapon, Dagger one thing.
const RULES = {
  servant: [{ entry_id: 'servant-monster', type: 'monsters' }, { entry_id: 'servant-spell', type: 'spells' }],
  barding: [{ entry_id: 'barding-trait', type: 'traits' }, { entry_id: 'barding-item', type: 'equipment' }],
  spikes: [{ entry_id: 'spikes-weapon', type: 'weapons' }, { entry_id: 'spikes-item', type: 'equipment' }],
  dagger: [{ entry_id: 'dagger-item', type: 'weapons' }],
}
const resolved = (refs) => refs.map(({ game_id }) => {
  const all = RULES[game_id] || []
  return all.length > 1 ? { game_id, entry_id: null, candidates: all } : { game_id, entry_id: all[0]?.entry_id ?? null }
})
const json = (x) => ({ ok: true, status: 200, text: async () => JSON.stringify(x), json: async () => structuredClone(x) })
let asked
const post = async (path, body) => {
  const { refs } = JSON.parse(body)
  asked.push(refs.map((r) => r.game_id))
  assert.equal(path, '/resolve')
  return json(resolved(refs))
}
const realFetch = globalThis.fetch
const warn = console.warn
beforeEach(() => { asked = []; forgetEntryIds() })
afterEach(() => { cleanup(); resetStore(); resetLocalStore(); setAnon(false); globalThis.fetch = realFetch; console.warn = warn })

test('the kind of row picks the entry an id shared by two kinds means', async () => {
  const room = { id: 'e1', content: [
    { id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' }, loadout: [{ ref: { game_id: 'barding' } }] } },
    { id: 'b', type: 'treasure', treasure: { ref: { base: { game_id: 'barding' }, modifications: [{ effect_game_id: 'servant' }], json: { game_id: 'dagger' } } } },
    { id: 'c', type: 'table', table: { rows: [{ monster: { ref: { game_id: 'servant' } } }, { treasure: { ref: { game_id: 'barding' } } }] } },
  ], treasure: [{ ref: { game_id: 'dagger' } }] }
  const before = structuredClone(room)
  const out = await fillEntryIds(room, { post })
  assert.deepEqual(room, before, 'the room it was given is left alone')
  const [a, b, c] = out.content
  assert.equal(a.monster.ref.entry_id, 'servant-monster')
  assert.equal(a.monster.loadout[0].ref.entry_id, 'barding-item')
  assert.deepEqual(b.treasure.ref, { base: { entry_id: 'barding-item', game_id: 'barding' }, modifications: [{ effect_entry_id: 'servant-spell', effect_game_id: 'servant' }], json: { game_id: 'dagger' } })
  assert.equal(c.table.rows[0].monster.ref.entry_id, 'servant-monster')
  assert.equal(c.table.rows[1].treasure.ref.entry_id, 'barding-item')
  assert.equal(out.treasure[0].ref.entry_id, 'dagger-item')
  assert.deepEqual(asked.map((a) => a.sort()), [['barding', 'dagger', 'servant']], 'one request, each id once')
  await fillEntryIds([room], { post })
  assert.equal(asked.length, 1, 'and not again')
})

test('a hazard row, kept under monster, doesn’t take a creature', async () => {
  const out = await fillEntryIds({ content: [{ type: 'hazard', monster: { ref: { game_id: 'servant' } } }] }, { post })
  assert.equal(out.content[0].monster.ref.entry_id, undefined)
  assert.ok(isUnclear('servant'))
})

test('two entries of the row’s own kind: not guessed, and the row says so', async () => {
  const out = await fillEntryIds({ content: [{ type: 'treasure', treasure: { ref: { game_id: 'spikes' } } }] }, { post })
  assert.deepEqual(out.content[0].treasure.ref, { game_id: 'spikes' })
  const { container, rerender } = render(React.createElement(EntryPending, { gameId: 'spikes', what: 'creature', failed: true, onRetry() {} }))
  assert.match(container.textContent, /^More than one entry in the rules has its id, .*Pick it again\.$/)
  rerender(React.createElement(EntryPending, { gameId: 'other', what: 'creature', failed: true, onRetry() {} }))
  assert.match(container.textContent, /other Retry/, 'any other failure still offers a retry')
  assert.match(errorMessage({ status: 409, body: { error: 'several entries share this id', candidates: RULES.spikes } }), /^more than one entry/)
})

test('a room whose refs all have entry ids asks nothing and comes back as it is', async () => {
  const room = { content: [{ type: 'monster', monster: { ref: { entry_id: 'x', game_id: 'servant' } } }, { type: 'treasure', treasure: { ref: { json: { name: 'Gem' } } } }] }
  assert.equal(await fillEntryIds(room, { post }), room)
  assert.equal(await fillEntryIds(null, { post }), null)
  assert.deepEqual(asked, [])
})

test('when the rules API fails or never answers, the room still loads, unchanged, and is asked about again', async () => {
  console.warn = () => {}
  const room = { content: [{ type: 'monster', monster: { ref: { game_id: 'servant' } } }] }
  assert.deepEqual(await fillEntryIds(room, { post: async () => ({ ok: false, status: 503 }) }), room)
  assert.deepEqual(await fillEntryIds(room, { post: () => new Promise(() => {}), wait: 5 }), room)
  assert.ok(!isUnclear('servant'))
  assert.equal((await fillEntryIds(room, { post })).content[0].monster.ref.entry_id, 'servant-monster')
})

test('more ids than the API takes at once go in parts', async () => {
  await fillEntryIds({ treasure: Array.from({ length: 501 }, (_, i) => ({ ref: { game_id: `g${i}` } })) }, { post })
  assert.deepEqual(asked.map((a) => a.length), [500, 1])
})

// A server that keeps what it's sent, as the API does.
function server(run) {
  let room = { id: 'e1', name: 'Pier', status: 'prepared', rev: 'r1', ...(run && { run_id: 'r9' }), content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' }, count: 1 } }] }
  const puts = []
  globalThis.fetch = async (url, o) => {
    if (url.endsWith('/resolve')) return post('/resolve', o.body)
    if (o.method === 'PUT') {
      const body = JSON.parse(o.body)
      puts.push({ url, body })
      room = { ...room, ...body, id: 'e1', rev: `r${puts.length + 1}` }
    }
    return json(url.endsWith('/encounters') ? [room] : room)
  }
  return puts
}

for (const run of [false, true]) test(`the next save keeps the entry id (${run ? 'a run' : 'a module'})`, async () => {
  const cid = run ? 'sh-run' : 'sh-mod'
  registerContext(cid, { moduleId: 'm9', ...(run && { runId: 'r9' }) })
  const puts = server(run)
  const room = await store.encounters.get(cid, 'e1')
  assert.equal(room.content[0].monster.ref.entry_id, 'servant-monster')
  assert.equal(puts.length, 0, 'reading saves nothing')
  store.encounters.edit(cid, 'e1', { ...room, name: 'Old pier' })
  await store.encounters.flush(cid, 'e1')
  assert.equal(flushState(encKey(cid, 'e1')), 'saved')
  assert.equal(puts.length, run ? 2 : 1)
  for (const { body } of puts) {
    assert.equal(body.name, 'Old pier')
    assert.deepEqual(body.content[0].monster.ref, { entry_id: 'servant-monster', game_id: 'servant' })
  }
})

test('a save put on top of someone else’s keeps the entry id', async () => {
  registerContext('sh-two', { moduleId: 'm9' })
  const theirs = { id: 'e1', name: 'Pier', notes: 'theirs', status: 'prepared', rev: 'r5', content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' }, count: 1 } }] }
  const puts = server(false)
  const room = await store.encounters.get('sh-two', 'e1')
  const plain = globalThis.fetch
  let refusals = 0
  globalThis.fetch = async (url, o) => {
    if (o.method !== 'PUT' || refusals++) return plain(url, o)
    const body = { error: 'changed', current: theirs }
    return { ok: false, status: 409, text: async () => JSON.stringify(body) }
  }
  store.encounters.edit('sh-two', 'e1', { ...room, name: 'Old pier' })
  await store.encounters.flush('sh-two', 'e1')
  assert.equal(puts.length, 1)
  assert.equal(puts[0].body.rev, 'r5')
  assert.equal(puts[0].body.name, 'Old pier')
  assert.deepEqual(puts[0].body.content[0].monster.ref, { entry_id: 'servant-monster', game_id: 'servant' })
})

test('with no sign-in too', async () => {
  setAnon(true)
  server(false)
  const { id } = await store.encounters.create('x', { name: 'A', content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' } } }] })
  resetStore()
  assert.equal((await store.encounters.get('x', id)).content[0].monster.ref.entry_id, 'servant-monster')
  assert.equal((await store.encounters.list('x'))[0].content[0].monster.ref.entry_id, 'servant-monster')
})
