import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { render, cleanup, fireEvent, screen } from '@testing-library/react'
import { fillEntryIds, forgetEntryIds, idProblem } from './entryIds.js'
import { store, resetStore, registerContext, encKey, flushState } from './store/store.js'
import { resetLocalStore } from './store/localStore.js'
import { setAnon } from './api/anon.js'
import HazardLine from './components/HazardLine.jsx'
import ItemComposeView from './components/ItemComposeView.jsx'
import { MERGED } from './revs.js'
import { buildInput, keyed } from './model.js'

// What the rules API knows: Servant is a monster and a spell, Barding an item and a trait,
// Spikes an item and a weapon, Dagger one thing.
const RULES = {
  servant: [{ entry_id: 'servant-monster', type: 'monsters', name: 'Unseen Servant' }, { entry_id: 'servant-spell', type: 'spells', name: 'Unseen Servant' }],
  barding: [{ entry_id: 'barding-trait', type: 'traits' }, { entry_id: 'barding-item', type: 'equipment' }],
  spikes: [{ entry_id: 'spikes-weapon', type: 'weapons', name: 'Wheel Spikes' }, { entry_id: 'spikes-item', type: 'equipment', name: 'Wheel Spikes' }],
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
  assert.equal(idProblem('servant').pick, true)
})

test('two entries of the row’s own kind: not guessed, and the row says so', async () => {
  const out = await fillEntryIds({ content: [{ type: 'treasure', treasure: { ref: { game_id: 'spikes' } } }] }, { post })
  assert.deepEqual(out.content[0].treasure.ref, { game_id: 'spikes' })
  const api = { entryFull: async () => { throw Object.assign(new Error('409'), { status: 409, body: { error: 'several entries share this id', candidates: RULES.spikes } }) } }
  render(React.createElement(ItemComposeView, { treasure: out.content[0].treasure, onChange() {}, deps: { api } }))
  assert.equal((await screen.findByText(/Could not load/)).textContent, 'Could not load Wheel Spikes: it matches more than one entry in the rules, so we can’t tell which one this is.')
})

test('an unclear creature, hazard or affliction row offers the search again, and keeps the rest of the row', async () => {
  await fillEntryIds({ content: [{ type: 'hazard', monster: { ref: { game_id: 'servant' } } }] }, { post })
  const hazard = { ref: { game_id: 'servant' }, count: 3, nickname: 'Bob' }
  const changes = []
  const props = { hazard, entryOf: () => null, entryFailed: () => true, onRetry() {}, onRemove() {}, onChange: (h) => changes.push(h) }
  const { rerender } = render(React.createElement(HazardLine, props))
  assert.match(screen.getByTestId('entry-unclear').textContent, /^“Unseen Servant” matches more than one entry in the rules/)
  fireEvent.click(screen.getByRole('button', { name: 'Pick Bob again' }))
  assert.deepEqual(changes, [{ ...hazard, ref: { game_id: '' } }])
  rerender(React.createElement(HazardLine, { ...props, disabled: true }))
  assert.match(screen.getByTestId('entry-unclear').textContent, /which one this is\.$/, 'no button where nothing can change')
})

test('a room whose refs all have entry ids asks nothing and comes back as it is', async () => {
  const room = { content: [{ type: 'monster', monster: { ref: { entry_id: 'x', game_id: 'servant' } } }, { type: 'treasure', treasure: { ref: { json: { name: 'Gem' } } } }] }
  assert.equal(await fillEntryIds(room, { post }), room)
  assert.equal(await fillEntryIds(null, { post }), null)
  assert.deepEqual(asked, [])
})

test('when the rules API fails, the room still loads, unchanged, and is asked about again', async () => {
  console.warn = () => {}
  const room = { content: [{ type: 'monster', monster: { ref: { game_id: 'servant' } } }] }
  assert.deepEqual(await fillEntryIds(room, { post: async () => ({ ok: false, status: 503 }) }), room)
  assert.equal(idProblem('servant').pick, false)
  assert.equal((await fillEntryIds(room, { post })).content[0].monster.ref.entry_id, 'servant-monster')
  assert.equal(idProblem('servant'), null)
})

test('no answer in time: the room loads, and the next ones don’t wait', async () => {
  console.warn = () => {}
  const room = { content: [{ type: 'monster', monster: { ref: { game_id: 'servant' } } }] }
  assert.deepEqual(await fillEntryIds(room, { post: () => new Promise(() => {}), wait: 5 }), room)
  assert.deepEqual(await fillEntryIds(room, { post: () => assert.fail('asked again at once') }), room)
})

test('an answer that comes too late still leaves the row saying to reload, until a room is read with it', async () => {
  console.warn = () => {}
  const room = { content: [{ type: 'monster', monster: { ref: { game_id: 'servant' } } }] }
  let answer
  await fillEntryIds(room, { post: (path, body) => new Promise((r) => (answer = () => r(post(path, body)))), wait: 5 })
  answer()
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(idProblem('servant').pick, false)
  assert.equal((await fillEntryIds(room, { post })).content[0].monster.ref.entry_id, 'servant-monster')
  assert.equal(idProblem('servant'), null)
})

test('entries with different names are listed, and without names the row still says why', async () => {
  RULES.two = [{ entry_id: '1', type: 'weapons', name: 'Cane' }, { entry_id: '2', type: 'equipment', name: 'Old Cane' }]
  await fillEntryIds({ treasure: [{ ref: { game_id: 'two' } }], monsters: [{ ref: { game_id: 'barding' } }] }, { post })
  assert.equal(idProblem('two').whole, 'Could not load item: more than one entry in the rules has its id (“Cane”, “Old Cane”), so we can’t tell which one it is.')
  assert.equal(idProblem('barding').line, 'More than one entry in the rules has its id, so we can’t tell which one it is.')
})

test('a Monster Lab change’s params are of its own kind, not the row’s', async () => {
  RULES.graveknight = [{ entry_id: 'gk-monster', type: 'monsters' }, { entry_id: 'gk-template', type: 'monster_templates' }]
  const change = (kind) => ({ kind, params: { game_id: 'graveknight' } })
  const out = await fillEntryIds({ content: [{ type: 'monster', monster: { ref: { base: { game_id: 'servant' }, modifications: [change('template'), change('bonus')] } } }] }, { post })
  assert.deepEqual(out.content[0].monster.ref.modifications.map((m) => m.params.entry_id), ['gk-template', undefined])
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

for (const removed of [false, true]) test(`ids that come only after someone else’s save are nobody’s change (${removed ? 'the GM removed the row' : 'the GM changed it'})`, async () => {
  console.warn = () => {}
  registerContext('sh-late', { moduleId: 'm9' })
  const puts = server(false)
  const plain = globalThis.fetch
  let up = false
  let refusals = 0
  const row = { id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' }, count: 1 } }
  // What they saved: a note, beside my row.
  const theirs = { id: 'e1', name: 'Pier', notes: 'theirs', status: 'prepared', rev: 'r5', content: [row] }
  globalThis.fetch = async (url, o) => {
    if (url.endsWith('/resolve') && !up) return { ok: false, status: 503 }
    if (o.method !== 'PUT' || refusals++) return plain(url, o)
    return { ok: false, status: 409, text: async () => JSON.stringify({ error: 'changed', current: theirs }) }
  }
  const room = await store.encounters.get('sh-late', 'e1')
  assert.equal(room.content[0].monster.ref.entry_id, undefined)
  up = true
  const mine = { base: { game_id: 'servant' }, modifications: [{ template_game_id: 'dagger', template_name: 'Elite' }], json: { name: 'x' } }
  const saved = await store.encounters.update('sh-late', 'e1', { ...buildInput(keyed(room)), name: removed ? 'Old pier' : 'Pier', content: removed ? [] : [{ ...row, monster: { ref: mine, count: 1 } }] }, { from: room })
  assert.deepEqual(saved[MERGED].lost, [])
  assert.deepEqual(puts.at(-1).body.content.map((c) => c.monster.ref.base?.game_id), removed ? [] : ['servant'])
})

test('picking again the entry an unclear id meant is a change, and is saved', async () => {
  registerContext('sh-pick', { moduleId: 'm9' })
  let room = { id: 'e1', name: 'Pier', status: 'prepared', rev: 'r1', content: [{ id: 'a', type: 'treasure', treasure: { ref: { game_id: 'spikes' }, qty: 1 } }] }
  globalThis.fetch = async (url, o) => {
    if (url.endsWith('/resolve')) return post('/resolve', o.body)
    if (o.method === 'PUT') room = { ...room, ...JSON.parse(o.body), rev: 'r2' }
    return json(room)
  }
  const page = await store.encounters.get('sh-pick', 'e1')
  const picked = { entry_id: 'spikes-weapon', game_id: 'spikes' }
  await store.encounters.update('sh-pick', 'e1', { ...buildInput(keyed(page)), content: [{ id: 'a', type: 'treasure', treasure: { ref: picked, qty: 1 } }] }, { from: page })
  assert.deepEqual(room.content[0].treasure.ref, picked)
})

test('with no sign-in too', async () => {
  setAnon(true)
  server(false)
  const { id } = await store.encounters.create('x', { name: 'A', content: [{ id: 'a', type: 'monster', monster: { ref: { game_id: 'servant' } } }] })
  resetStore()
  assert.equal((await store.encounters.get('x', id)).content[0].monster.ref.entry_id, 'servant-monster')
  assert.equal((await store.encounters.list('x'))[0].content[0].monster.ref.entry_id, 'servant-monster')
})
