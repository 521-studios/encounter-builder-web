import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { render, screen, cleanup, fireEvent, waitFor, within } from '@testing-library/react'
import { apply, untagItems } from '@521studios/monster-lab/engine'
import EncounterEditor from './EncounterEditor.jsx'
import MonsterLine from './MonsterLine.jsx'
import { EditionContext } from '../edition.js'
import { WithReadingPanel } from '../readingPanel.jsx'
import { setTokenProvider } from '../api/token.js'
import { anyHeld, registerContext, resetStore, store } from '../store/store.js'

const entry = { ...JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url))), name: 'Boggard Hunter', 'game-id': 'hunter', schema_version: 1.4 }
const realFetch = globalThis.fetch
let replayed
let asked // every URL fetched
let applied // the templates applied
let elite // the list's Elite
let gear // the replayed creature's
let gate // what a replay waits for
let refusal // a replay's status when the server refuses it
let saves // the encounters PUT
let refusals // what the next PUTs are answered with: [status, error]
let puts
let slow // what the 'slow' creature's entry waits for
let deleteFails
const ELITE = { game_id: 'elite', name: 'Elite', edition: entry.edition, current_schema_version: '1.0' }
const ok = (body) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body), json: async () => body })
const parts = (creature) => `--x\nname="patches"\n{"applied_patches":[]}\n--x\nname="creature"\n${JSON.stringify(creature)}\n--x--`
beforeEach(() => {
  setTokenProvider(async () => 't')
  replayed = []
  asked = []
  applied = []
  elite = ELITE
  gear = entry.stat_block.gear
  saves = []
  refusals = []
  puts = 0
  deleteFails = false
  gate = null
  refusal = null
  globalThis.fetch = async (url, opts = {}) => {
    asked.push(String(url))
    let body = { results: [], total: 0 }
    if (/\/entries\/(hunter|c1|slow)\//.test(String(url))) body = entry
    if (String(url).includes('/entries/slow/')) await slow
    if (String(url).includes('/api/ml/replay')) {
      const rec = JSON.parse(opts.body)
      replayed.push(rec)
      if (!rec.base) { // from a road map, which the engine makes here as it does there
        if (refusal === 'stuck') return ok({ replay: 'failed', replay_error: 'the rules are down' })
        if (refusal) return { ok: false, status: refusal, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"error":"too many changes"}' }
        await gate
        const json = rec.steps.filter((s) => s.kind !== 'template').reduce((c, s) => apply(c, s).creature, null)
        return ok({ replay: 'done', json: { ...untagItems(json), name: rec.name }, ref: {}, level: 3 })
      }
      const own = rec.base.json // a homebrew creature's
      if (own && !rec.steps.length) return ok({ replay: 'done', json: own, ref: {}, level: 1 })
      if (own) return ok({ replay: 'done', json: { ...own, name: `Elite ${rec.name}`, stat_block: { ...own.stat_block, creature_type: { ...own.stat_block.creature_type, level: 2 } } }, ref: {}, level: 2 })
      const json = { ...entry, name: rec.name, stat_block: { ...entry.stat_block, gear } }
      const named = rec.name === entry.name ? [] : [{ kind: 'set', params: { target: '/name', value: rec.name } }] // as the server says it
      const ref = { base: rec.base, modifications: [...rec.steps.map(({ on, ...s }) => s), ...named] } // eslint-disable-line no-unused-vars
      body = { replay: 'done', json, ref, level: 1 }
    }
    if (String(url).includes('type=monster_templates')) body = { results: [elite, { ...ELITE, game_id: 'weak', name: 'Weak' }], total: 2 }
    if (String(url).includes('/api/ml/replay')) await gate
    if (String(url).endsWith('/encounters/e1')) {
      const failed = (status, error, no = { error }) => ({ ok: false, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(no), json: async () => no })
      if (opts.method === 'DELETE' && deleteFails) return failed(500, 'try again')
      if (opts.method === 'PUT') puts++
      if (opts.method === 'PUT' && refusals.length) return failed(...refusals.shift())
      if (opts.method === 'PUT') saves.push(JSON.parse(opts.body))
      body = saves.at(-1) || room
    }
    if (/\/(chapters|encounters)$/.test(String(url))) body = []
    if (String(url).endsWith('/api/app/me')) body = { combat_push: true }
    if (refusal && String(url).includes('/api/ml/replay')) {
      const no = { error: 'too many changes' }
      return { ok: false, status: refusal, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(no), json: async () => no }
    }
    if (String(url).endsWith('/templates/apply')) {
      const { template_game_id, template_version } = JSON.parse(opts.body)
      if (!template_version) applied.push(template_game_id) // with a version it's Monster Lab's own request
    }
    const text = String(url).endsWith('/templates/apply') ? parts(JSON.parse(opts.body).creature) : JSON.stringify(body)
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => text, json: async () => body }
  }
})
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})

const plain = { ref: { game_id: 'hunter' }, count: 1, loadout: [] }
const line = (props) => <MonsterLine monster={plain} itemId="a" entryOf={() => entry} onChange={() => {}} onRemove={() => {}} {...props} />
const show = () => fireEvent.click(screen.getByRole('button', { name: /^show stat block/ }))

const addButton = () => screen.queryByRole('button', { name: 'Add a template to Boggard Hunter' })
const templateSearch = () => screen.findByRole('button', { name: 'Elite' })

// 6rxs.4
test('the closed card’s button opens the editor on its templates, and Done closes the card again', async () => {
  let row = plain
  const props = () => line({ monster: row, onUpdate: async (fn) => { row = fn(row); view.rerender(props()) } })
  const view = render(props())
  assert.equal(addButton().getAttribute('aria-describedby'), null)
  fireEvent.click(addButton())
  await templateSearch()
  assert.equal(addButton(), null, 'the Lab has its own')
  assert.equal(screen.queryByTestId('module-note'), null)
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Elite' }).disabled, false))
  fireEvent.click(screen.getByRole('button', { name: 'Elite' }))
  await waitFor(() => assert.equal(row.lab_record?.steps.length, 1))
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  assert.equal(document.querySelector('.monster-view'), null, 'closed, as it was')
  const back = await screen.findByRole('button', { name: /^Add a template to/ })
  assert.equal(document.activeElement, back)
})

test('Done leaves an open card open; closing the card while the editor loads forgets the press', async () => {
  render(line({ onUpdate: async () => {} }))
  show()
  await screen.findByText(/^Perception/)
  fireEvent.click(addButton())
  await templateSearch()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Edit creature' }).disabled, false))
  assert.equal(document.activeElement, addButton(), 'not Edit creature')
  const caret = () => fireEvent.click(screen.getByRole('button', { name: /^(show|hide) stat block/ }))
  caret()
  fireEvent.click(addButton())
  assert.equal(addButton(), null)
  caret()
  assert.ok(addButton())
  assert.notEqual(document.activeElement, addButton(), 'only Done gives it the focus')
  caret()
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Edit creature' }).disabled, false))
  assert.equal(screen.queryByRole('button', { name: 'Done' }), null)
  await edit()
  fireEvent.click(await screen.findByRole('button', { name: 'Done' }))
  await screen.findByRole('button', { name: 'Edit creature' }) // still open: only the card's button puts the card back
})

test('on a wide screen the button opens the reading panel, and Done empties it', async () => {
  const real = window.matchMedia
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  try {
    render(<WithReadingPanel>{line({ onUpdate: async () => {} })}</WithReadingPanel>)
    fireEvent.click(addButton())
    await templateSearch()
    const panel = screen.getByTestId('reading-panel')
    assert.ok(panel.querySelector('.lab'))
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    assert.equal(panel.querySelector('.monster-view'), null)
    assert.equal(document.activeElement, addButton())
  } finally {
    window.matchMedia = real
  }
})

test('a press still loading gives way to an editor opened since on another row', async () => {
  let load
  slow = new Promise((r) => (load = r))
  const onUpdate = async () => {}
  render(<><div data-testid="one">{line({ onUpdate, monster: { ...plain, ref: { game_id: 'slow' } } })}</div><div data-testid="two">{line({ onUpdate, itemId: 'b' })}</div></>)
  const [one, two] = ['one', 'two'].map((id) => within(screen.getByTestId(id)))
  fireEvent.click(one.getByRole('button', { name: /^Add a template/ }))
  one.getByText('Opening the editor…')
  fireEvent.click(two.getByRole('button', { name: /^show stat block/ }))
  await edit(two)
  await two.findByLabelText('Name')
  load()
  await waitFor(() => assert.equal(one.getByRole('button', { name: 'Edit creature' }).disabled, false))
  assert.ok(two.getByLabelText('Name'))
  assert.ok(one.getByRole('button', { name: /^Add a template/ }))
})

test('a Monster Lab creature’s changes stay in the encounter, except in a run', async () => {
  const monster = { ...plain, ref: { base: { game_id: 'hunter' }, modifications: [{ kind: 'set', params: { target: '/name', value: 'Grub' } }], json: { ...entry, name: 'Grub' } } }
  for (const moduleNote of [undefined, 'This changes the module.']) {
    render(line({ onUpdate: async () => {}, monster, moduleNote }))
    show()
    await edit()
    await screen.findByLabelText('Name')
    assert.equal(Boolean(screen.queryByTestId('lab-local-note')), !moduleNote)
    cleanup()
  }
})

test('j9bbm: changing a placed Monster Lab creature sends and keeps its authors’ credits, now and when it’s opened again', async () => {
  const lab_credits = [{ title: 'Grub', author: 'Ann', year: 2026 }]
  let row = { ...plain, ref: { base: { game_id: 'hunter' }, modifications: [{ kind: 'set', params: { target: '/name', value: 'Grub' } }], json: { ...entry, name: 'Grub', lab_credits } } }
  const props = () => line({ monster: row, onUpdate: async (fn) => { row = fn(row); view.rerender(props()) } })
  const view = render(props())
  show()
  for (const name of ['Grubb', 'Grubbb']) {
    await edit()
    const field = await screen.findByLabelText('Name')
    fireEvent.change(field, { target: { value: name } })
    fireEvent.blur(field)
    await waitFor(() => assert.equal(row.lab_record?.name, name))
    assert.deepEqual(replayed.at(-1).credits, lab_credits)
    assert.deepEqual(row.lab_record.credits, lab_credits)
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  }
})

test('no template button while the creature loads, or on a row that can’t change', () => {
  render(line({ onUpdate: async () => {}, entryOf: () => null }))
  assert.equal(screen.queryByRole('button', { name: /^Add a template/ }), null)
  cleanup()
  render(line({ onUpdate: async () => {}, disabled: true }))
  assert.equal(addButton(), null)
})

test('the editor opens in the row, changes it once the server has worked it out, and Done only closes', async () => {
  let row = plain
  const updates = []
  const onUpdate = async (fn) => updates.push((row = fn(row)))
  render(line({ onUpdate }))
  show()
  assert.equal(screen.queryByLabelText('pronouns'), null, 'the closed row has no fields')
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Edit creature' }).disabled, false))
  fireEvent.click(screen.getByRole('button', { name: 'Edit creature' }))
  const name = await screen.findByLabelText('Name')
  assert.deepEqual(updates, [], 'opening changes nothing')
  fireEvent.change(name, { target: { value: 'Grub' } })
  fireEvent.blur(name)
  await waitFor(() => assert.equal(updates.length, 1))
  assert.equal(replayed.at(-1).name, 'Grub')
  assert.equal(row.lab_record.name, 'Grub')
  assert.equal(row.ref.json.name, 'Grub')
  assert.equal(anyHeld(), false)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await screen.findByRole('button', { name: 'Edit creature' })
  assert.equal(updates.length, 1)
})

const edit = async (within_ = screen) => {
  await waitFor(() => assert.equal(within_.getByRole('button', { name: 'Edit creature' }).disabled, false))
  fireEvent.click(within_.getByRole('button', { name: 'Edit creature' }))
}
const rename = (field, value) => {
  fireEvent.change(field, { target: { value } })
  fireEvent.blur(field)
}

test('a kept record reopens as it was, and an old elite row opens with Elite on', async () => {
  const lab_record = { name: 'Grub', base: { game_id: 'hunter', version: '1.4' }, steps: [] }
  const json = { ...entry, name: 'Grub' }
  render(line({ onUpdate: async () => {}, monster: { ...plain, lab_record, ref: { base: { game_id: 'hunter' }, modifications: [{ kind: 'set', params: { target: '/name', value: 'Grub' } }], json } } }))
  show()
  await edit()
  assert.equal((await screen.findByLabelText('Name')).value, 'Grub')
  cleanup()
  let row = { ...plain, adjustment: 'elite' }
  render(line({ onUpdate: async (fn) => (row = fn(row)), monster: row }))
  show()
  await edit()
  assert.equal((await screen.findByRole('button', { name: 'Elite' })).getAttribute('aria-pressed'), 'true')
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'she/her' } })
  assert.equal(row.adjustment, 'none')
  assert.equal(row.ref.modifications[0].template_name, 'Elite', 'the template the adjustment meant')
})

// quck.5.4: two entries can share a game_id.
test('an old elite row with an entry id opens, applies Elite and is saved by entry ids', async () => {
  elite = { ...ELITE, entry_id: 't1' }
  let row = { ...plain, ref: { entry_id: 'c1', game_id: 'hunter' }, adjustment: 'elite' }
  render(line({ onUpdate: async (fn) => (row = fn(row)), monster: row }))
  show()
  await edit()
  await screen.findByRole('button', { name: 'Elite' })
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'she/her' } })
  assert.deepEqual(row.ref.base, { entry_id: 'c1', game_id: 'hunter' })
  assert.deepEqual([row.ref.modifications[0].template_entry_id, row.ref.modifications[0].template_game_id], ['t1', 'elite'])
  assert.deepEqual([...new Set(applied)], ['t1'])
  assert.deepEqual(asked.filter((u) => u.includes('/entries/hunter/')), [])
})

test('a record kept before entry ids opens and is saved by the row’s entry id', async () => {
  const lab_record = { name: 'Grub', base: { game_id: 'hunter', version: '1.4' }, steps: [] }
  let row = { ...plain, lab_record, ref: { base: { entry_id: 'c1', game_id: 'hunter' }, modifications: [{ kind: 'set', params: { target: '/name', value: 'Grub' } }], json: { ...entry, name: 'Grub' } } }
  render(line({ onUpdate: async (fn) => (row = fn(row)), monster: row }))
  show()
  await edit()
  rename(await screen.findByLabelText('Name'), 'Bob')
  const base = { entry_id: 'c1', game_id: 'hunter', version: '1.4' }
  await waitFor(() => assert.equal(row.lab_record.name, 'Bob'))
  assert.deepEqual([row.lab_record.base, row.ref.base], [base, base])
  assert.deepEqual(asked.filter((u) => u.includes('/entries/hunter/')), [])
})

test('opening one row closes the other', async () => {
  const onUpdate = async () => {}
  render(<><div data-testid="one">{line({ onUpdate })}</div><div data-testid="two">{line({ onUpdate, itemId: 'b' })}</div></>)
  const [one, two] = ['one', 'two'].map((id) => within(screen.getByTestId(id)))
  for (const r of [one, two]) {
    fireEvent.click(r.getByRole('button', { name: /^show stat block/ }))
    await edit(r)
    await r.findByLabelText('Name')
  }
  assert.equal(one.queryByLabelText('Name'), null)
  await one.findByRole('button', { name: 'Edit creature' })
})

test('adding an item in the editor opens the equipment list on a new, focused line', async () => {
  let row = plain
  const props = () => line({ monster: row, onUpdate: async () => {}, onChange: (m) => { row = m; view.rerender(props()) } })
  const view = render(props())
  show()
  await edit()
  await screen.findByLabelText('Name')
  fireEvent.click(await screen.findByRole('button', { name: 'Add an item' }))
  assert.equal(row.loadout.length, 1)
  assert.ok(screen.getByTestId('loadout-line').contains(document.activeElement))
})

registerContext('m1', { moduleId: 'm1' })
const room = { id: 'e1', name: 'A1', status: 'prepared', room_type: 'combat', exits: [], content: [{ id: 'a', type: 'monster', monster: plain }] }
const openRoom = async (props) => {
  render(<EncounterEditor campaignId="m1" context={{ kind: 'module' }} encounterId="e1" onClose={() => {}} {...props} />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Encounter' }))
  await screen.findByRole('button', { name: /^show stat block/ })
  show()
}

test('hvqsb: a room whose only creature was rolled on a table can be sent; one with no creature to send can’t', async () => {
  registerContext('run:r1', { moduleId: 'm1', runId: 'r1' })
  const was = { ...room }
  try {
    const table = { id: 't', type: 'table', table: { name: 'Woods', die: 'd6', rows: [{ min: 1, max: 3, text: 'Wind.' }, { min: 4, max: 6, monster: plain }] } }
    const hazard = { id: 'h', type: 'hazard', monster: plain }
    const outcome = { id: 'o', type: 'resolution', resolution: { name: 'They call for help' } }
    for (const [value, sendable, content] of [[null, false, [table]], [1, false, [table]], [5, true, [table]], [null, false, [table, hazard]], [5, false, [outcome, { ...table, if_resolved: ['o'] }]]]) {
      room.content = content
      room.rolled = value ? { t: [{ id: 'r', value }] } : {}
      render(<EncounterEditor campaignId="run:r1" context={{ kind: 'run', letsRollGameId: 'g1' }} encounterId="e1" onClose={() => {}} />)
      fireEvent.click(await screen.findByRole('tab', { name: 'Encounter' }))
      await screen.findByTestId('table-card')
      if (sendable) await screen.findByTestId('push-combat')
      else {
        await new Promise((r) => setTimeout(r, 50)) // the flag has come
        assert.equal(screen.queryByTestId('push-combat'), null, `rolled ${value}, ${content.map((c) => c.type)}`)
      }
      cleanup()
      resetStore()
    }
  } finally {
    for (const k of Object.keys(room)) delete room[k]
    Object.assign(room, was)
  }
})

// 6rxs.4: Devon, 2026-12-28: a change made in a run goes to the module, and the screen says so.
test('a run’s creature opens in the editor and says that the module changes; a released one has no button', async () => {
  registerContext('run:r1', { moduleId: 'm1', runId: 'r1' })
  const inRun = { campaignId: 'run:r1', context: { kind: 'run', letsRollGameId: 'g1' } }
  const says = 'This changes the module, so every run of it gets the change.'
  const send = ' Press “Update lets-roll” to send it to the fight.'
  const was = { ...room }
  try {
    const sent = { lets_roll_encounter_id: 7 }
    for (const [combat_push, status, note] of [[undefined, 'prepared', says], [sent, 'prepared', says + send], [sent, 'complete', says]]) { // a complete room has no such button
      Object.assign(room, { combat_push, status })
      await openRoom(inRun)
      await screen.findByRole('button', { name: /^Add a template to/ })
      assert.equal(document.getElementById(screen.getByRole('button', { name: /^Add a template to/ }).getAttribute('aria-describedby')).textContent, 'changes the module')
      await edit()
      await screen.findByRole('button', { name: 'Done' })
      if (note !== says) await screen.findByTestId('push-combat')
      assert.equal(screen.getByTestId('module-note').textContent, note)
      cleanup()
      resetStore()
    }
    room.status = 'released'
    await openRoom(inRun)
    await screen.findByText(/^Perception/)
    assert.equal(screen.queryByRole('button', { name: /^Add a template|Edit creature/ }), null)
  } finally {
    for (const k of Object.keys(room)) delete room[k]
    Object.assign(room, was)
  }
})

test('a change still being worked out counts as unsaved, and opening the row again waits for it', async () => {
  let open
  await openRoom()
  await edit()
  const name = await screen.findByLabelText('Name')
  gate = new Promise((r) => (open = r))
  rename(name, 'Grub')
  await waitFor(() => assert.match(screen.getByTestId('save-state').textContent, /Unsaved/))
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await edit()
  await screen.findByText('Finishing your last change…')
  fireEvent.click(within(document.querySelector('.monster-view')).getByRole('button', { name: 'Close' }))
  await edit()
  await screen.findByText('Finishing your last change…')
  open()
  assert.equal((await screen.findByLabelText('Name')).value, 'Grub')
  await store.encounters.flush('m1', 'e1')
  assert.equal(saves.at(-1).content[0].monster.lab_record.name, 'Grub')
})

test('a change that finishes after the encounter was closed and opened again goes in with what was changed since', async () => {
  let open
  await openRoom()
  await edit()
  const name = await screen.findByLabelText('Name')
  gate = new Promise((r) => (open = r))
  rename(name, 'Grub')
  await waitFor(() => assert.equal(anyHeld(), true))
  cleanup()
  await openRoom()
  fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A2' } })
  open()
  await waitFor(() => assert.equal(anyHeld(), false))
  await store.encounters.flush('m1', 'e1')
  assert.equal(saves.at(-1).name, 'A2')
  assert.equal(saves.at(-1).content[0].monster.lab_record.name, 'Grub')
})

// i8je: a random table's rows have no ids.
const table = (...rows) => ({ content: [{ id: 't', type: 'table', table: { name: 'Woods', die: 'd6', rows: rows.map((r, i) => ({ min: i + 1, max: i + 1, ...r })) } }] })
const inTable = async (rows, go) => {
  const was = room.content
  Object.assign(room, table(...rows))
  try {
    await go()
  } finally {
    room.content = was
  }
}
const savedRows = async () => {
  await store.encounters.flush('m1', 'e1')
  return saves.at(-1).content[0].table.rows
}

test('a creature on a random table opens in the editor, keeps its template and opens on it again', () => inTable([{ text: 'Wind' }, { text: 'A hunter', monster: { ...plain, adjustment: 'elite' } }], async () => {
  await openRoom()
  await screen.findByRole('button', { name: /^Add a template to/ })
  await edit()
  assert.equal((await screen.findByRole('button', { name: 'Elite' })).getAttribute('aria-pressed'), 'true', 'from its old adjustment')
  assert.equal(screen.queryByTestId('module-note'), null)
  rename(screen.getByLabelText('Name'), 'Grub')
  await waitFor(async () => assert.equal((await savedRows())[1].monster.lab_record?.name, 'Grub'))
  const [wind, row] = await savedRows()
  assert.deepEqual(wind, { min: 1, max: 1, text: 'Wind' }, 'no client keys')
  assert.deepEqual([Object.keys(row).sort(), '_key' in row.monster], [['max', 'min', 'monster', 'text'], false])
  assert.deepEqual([row.monster.lab_record.name, row.monster.lab_record.steps.length, row.monster.adjustment, row.monster.ref.json.name], ['Grub', 1, 'none', 'Grub'])
  cleanup()
  resetStore()
  registerContext('m1', { moduleId: 'm1' })
  await openRoom()
  await edit()
  assert.equal((await screen.findByLabelText('Name')).value, 'Grub')
}))

test('a change to a table’s creature that finishes late finds its row, or is dropped and the GM told', () => inTable([{ text: 'Wind' }, { text: 'A hunter', monster: plain }], async () => {
  const gone = () => screen.queryByText(/^\S.* was removed from its table before/)
  const confirm = window.confirm
  window.confirm = () => true
  const kind = (n, value) => fireEvent.change(screen.getByLabelText(`row ${n} result`), { target: { value } })
  const reopen = async () => {
    cleanup()
    await openRoom()
  }
  try {
    for (const [what, since, kept] of [
      ['a row above went', () => fireEvent.click(screen.getByRole('button', { name: 'Remove row 1' })), ['Grub']],
      ['its text changed', () => fireEvent.change(screen.getByLabelText('row 2 text'), { target: { value: 'Two hunters' } }), [undefined, 'Grub']],
      ['the encounter was opened again', async () => {
        await reopen()
        fireEvent.change(screen.getByLabelText('row 2 text'), { target: { value: 'Two hunters' } })
      }, [undefined, 'Grub']],
      ['its row went', () => fireEvent.click(screen.getByRole('button', { name: 'Remove row 2' })), [undefined]],
      ['its row got another creature', () => { kind(2, 'text'); kind(2, 'creature') }, [undefined, undefined]],
      ['opened again, then its row went', async () => {
        await reopen()
        fireEvent.click(screen.getByRole('button', { name: 'Remove row 2' }))
      }, [undefined]],
    ]) {
      let open
      await openRoom()
      await edit()
      const name = await screen.findByLabelText('Name')
      gate = new Promise((r) => (open = r))
      rename(name, 'Grub')
      await waitFor(() => assert.equal(anyHeld(), true))
      await since()
      open()
      await waitFor(() => assert.equal(anyHeld(), false))
      const rows = await savedRows()
      assert.deepEqual(rows.map((r) => r.monster?.lab_record?.name), kept, what)
      assert.equal(Boolean(gone()), !kept.includes('Grub'), what)
      if (gone()) assert.match(gone().textContent, /^Boggard Hunter was removed/)
      if (gone()) fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
      assert.equal(gone(), null)
      cleanup()
      resetStore()
      registerContext('m1', { moduleId: 'm1' })
      saves = []
      gate = null
    }
  } finally {
    window.confirm = confirm
  }
}))

test('a change the server refuses to work out leaves nothing unsaved and the row as it was', async () => {
  let open
  const updates = []
  render(line({ onUpdate: async (fn) => updates.push(fn(plain)) }))
  show()
  await edit()
  const name = await screen.findByLabelText('Name')
  refusal = 400
  gate = new Promise((r) => (open = r))
  rename(name, 'Grub')
  await waitFor(() => assert.equal(anyHeld(), true))
  assert.equal(screen.queryByTestId('lab-failing'), null, 'not failing yet')
  open()
  await waitFor(() => assert.equal(anyHeld(), false))
  await waitFor(() => assert.equal(screen.getByLabelText('Name').value, entry.name))
  assert.deepEqual(updates, [])
})

for (const [end, status] of [['answers', null], ['refuses the change', 400]]) {
  test(`the row says that changes aren't saved while Monster Lab keeps failing, until it ${end}`, async () => {
    render(line({ onUpdate: async (fn) => fn(plain) }))
    show()
    await edit()
    const name = await screen.findByLabelText('Name')
    refusal = 503
    rename(name, 'Grub')
    const said = await screen.findByTestId('lab-failing', {}, { timeout: 8000 }) // the third try, 3 s in
    assert.match(said.textContent, /aren’t saved yet/)
    assert.doesNotMatch(said.textContent, /too many changes|503/, 'never the raw reason')
    refusal = status
    await waitFor(() => assert.equal(screen.queryByTestId('lab-failing'), null), { timeout: 8000 }) // the fourth, 4 s later
    assert.equal(anyHeld(), false)
  })
}

test('closed and opened again while Monster Lab keeps failing, the row and the save state still say so', async () => {
  await openRoom()
  await edit()
  const name = await screen.findByLabelText('Name')
  refusal = 503
  rename(name, 'Grub')
  await screen.findByTestId('lab-failing', {}, { timeout: 8000 })
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  assert.equal(screen.queryByTestId('lab-failing'), null)
  assert.equal(screen.getByTestId('save-state').textContent, 'Unsaved: Monster Lab isn’t answering')
  await edit()
  await screen.findByText('Finishing your last change…')
  screen.getByTestId('lab-failing')
  refusal = null
  assert.equal((await screen.findByLabelText('Name', {}, { timeout: 8000 })).value, 'Grub')
  assert.equal(screen.queryByTestId('lab-failing'), null)
  assert.doesNotMatch(screen.getByTestId('save-state').textContent, /Monster Lab/)
})

test('Weak takes the place of Elite in the row', async () => {
  let row = { ...plain, adjustment: 'elite' }
  render(line({ onUpdate: async (fn) => (row = fn(row)), monster: row }))
  show()
  await edit()
  const weak = await screen.findByRole('button', { name: 'Weak' })
  await waitFor(() => assert.equal(weak.disabled, false))
  fireEvent.click(weak)
  await waitFor(() => assert.deepEqual(row.lab_record?.steps.map((s) => s.params.name), ['Weak']))
  assert.equal(row.adjustment, 'none')
  assert.equal(anyHeld(), false)
})

const TOO_BIG = [400, 'content[0]: lab_record is over 100 KB']
test('a refused change still says so once the row is closed and the old creature is saved again', async () => {
  const told = []
  await openRoom({ onSaveError: () => told.push('failed'), onSaveOk: () => told.push('ok') })
  await edit()
  const name = await screen.findByLabelText('Name')
  refusals = [TOO_BIG]
  rename(name, 'Grub')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await screen.findByText(/too big to save/)
  await waitFor(() => assert.equal(saves.length, 1), { timeout: 3000 })
  await waitFor(() => assert.equal(screen.getByTestId('save-state').textContent, 'Saved'))
  assert.equal(saves[0].content[0].monster.lab_record, undefined)
  assert.ok(screen.getByText(/too big to save/))
  assert.ok(screen.getByText('That wasn’t saved: that change makes the creature too big to save.'))
  assert.deepEqual(told, [], 'the page’s banner would say it twice')
  fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A2' } })
  await waitFor(() => assert.deepEqual(told, ['ok']), { timeout: 3000 })
  assert.equal(screen.queryByText(/too big to save/), null, 'gone with the next change saved')
})

test('g48j2: an ordinary save the server refuses says why in the room, without the page’s banner', async () => {
  const told = []
  await openRoom({ onSaveError: () => told.push('failed') })
  refusals = [[400, "couldn't read the picture you added"], [500, 'could not save encounter']]
  fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A2' } })
  await screen.findByText('That wasn’t saved: couldn\'t read the picture you added.', {}, { timeout: 3000 })
  assert.deepEqual(told, [])
  fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A3' } })
  await screen.findByText('That wasn’t saved: could not save encounter.', {}, { timeout: 3000 })
  assert.deepEqual(told, ['failed'])
  await store.encounters.flush('m1', 'e1')
})

test('a change refused after the GM left the encounter is told by the page', async () => {
  const told = []
  await openRoom({ onSaveError: (what) => told.push(what) })
  await edit()
  const name = await screen.findByLabelText('Name')
  refusals = [TOO_BIG]
  rename(name, 'Grub')
  await waitFor(() => assert.equal(anyHeld(), true))
  cleanup()
  await waitFor(() => assert.equal(told.length, 1), { timeout: 4000 })
  await store.encounters.flush('m1', 'e1')
})

test('when the old creature cannot be saved back either, the error says why', async () => {
  const told = []
  await openRoom({ onSaveError: () => told.push('failed') })
  await edit()
  const name = await screen.findByLabelText('Name')
  refusals = [TOO_BIG, [403, 'not your module']]
  rename(name, 'Grub')
  await screen.findAllByText(/too big to save/) // the editor and the page both say it
  await screen.findByText('That wasn\'t saved: that change makes the creature too big to save. This is what is saved.')
  await screen.findAllByText(/not your module/, {}, { timeout: 3000 })
  assert.deepEqual(told, ['failed'], 'any other failed save still raises the banner')
  await store.encounters.flush('m1', 'e1')
  assert.equal(saves.at(-1).content[0].monster.lab_record, undefined, 'saved on the next try')
})

test('an edit made just before a delete that fails is still saved, and nothing is sent without one', async () => {
  const realConfirm = window.confirm
  window.confirm = () => true
  try {
    await openRoom()
    deleteFails = true
    fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
    fireEvent.click(screen.getByRole('button', { name: /^delete/i }))
    await screen.findByText(/try again/)
    assert.equal(screen.getByTestId('save-state').textContent, 'Saved')
    await store.encounters.flush('m1', 'e1')
    assert.equal(puts, 0)
    fireEvent.change(screen.getByLabelText('encounter name'), { target: { value: 'A2' } })
    fireEvent.click(screen.getByRole('button', { name: /^delete/i }))
    await waitFor(() => assert.equal(saves.at(-1)?.name, 'A2'), { timeout: 3000 })
  } finally {
    window.confirm = realConfirm
  }
})

test('equipment is worked out on the creature as it is now, and refused pronouns leave their field', async () => {
  let refuse = false
  const onUpdate = async () => {
    if (refuse) throw Object.assign(new Error('too big'), { status: 413 })
  }
  render(line({ onUpdate, monster: { ...plain, loadout_seeded: true } }))
  show()
  await edit()
  gear = [{ name: 'whip', links: [{ name: 'whip', aonid: 4242, 'game-obj': 'Weapons' }] }]
  rename(await screen.findByLabelText('Name'), 'Grub')
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'she/her' } })
  await waitFor(() => assert.ok(asked.some((u) => u.includes('4242')), 'the new item is looked up'))
  refuse = true
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'they/them' } })
  await waitFor(() => assert.equal(screen.getByLabelText('pronouns').value, 'she/her'))
})

// 6rxs.5
const { 'game-id': _id, edition: _edition, schema_version: _version, ...block } = entry // eslint-disable-line no-unused-vars
const hag = { ref: { json: { ...block, name: 'Marsh Hag' } }, count: 1, loadout: [] }
const own = (props) => line({ entryOf: () => null, ...props })
// A row that keeps what it's given, as the encounter does.
const kept = (row, props = {}) => {
  const at = { row }
  const draw = () => own({ monster: at.row, onChange: (r) => { at.row = r; at.view.rerender(draw()) }, onUpdate: async (fn) => { at.row = fn(at.row); at.view.rerender(draw()) }, ...props })
  at.view = render(draw())
  return at
}
const level = () => screen.queryByLabelText('custom creature level')
const pressElite = async () => {
  const button = () => screen.getAllByRole('button', { name: 'Elite' })[0] // the open search lists it too
  await waitFor(() => assert.equal(button().disabled, false))
  fireEvent.click(button())
}

// The fixture has an alignment, so the Lab is told it's legacy, as the test's Elite is.
test('a whole homebrew creature opens in the editor, and taking its template off gives it and its fields back', async () => {
  const at = kept(hag)
  show()
  assert.ok(level())
  await edit()
  await templateSearch()
  assert.equal(level(), null, 'one place to type a level')
  await pressElite()
  await waitFor(() => assert.equal(at.row.lab_record?.steps.length, 1))
  assert.ok(screen.getByRole('button', { name: 'Done' }), 'the new level leaves the editor open')
  assert.equal(at.row.lab_record.name, 'Marsh Hag')
  assert.deepEqual(at.row.lab_record.base, { json: hag.ref.json }, 'the original, as it was')
  assert.deepEqual(replayed.at(-1).base, { json: { ...hag.ref.json, edition: 'legacy', schema_version: 1.4 } }, 'with what the Lab needs')
  assert.deepEqual(Object.keys(at.row.ref), ['json'])
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 2')
  assert.match(document.querySelector('.monster-expand').textContent, /Elite Marsh Hag/)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  assert.equal(level(), null, 'a changed creature has only the Lab')
  assert.equal(screen.queryByRole('button', { name: /^paste/ }), null)

  await edit()
  await pressElite()
  await waitFor(() => assert.equal(at.row.lab_record, undefined))
  assert.deepEqual(at.row.ref, hag.ref)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => assert.equal(document.activeElement.textContent, 'Edit creature'))
  level().focus()
  fireEvent.change(level(), { target: { value: '9' } })
  await waitFor(() => assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 9'))
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Edit creature' }).disabled, false))
  assert.equal(document.activeElement, level(), 'typing keeps the focus')
})

test('homebrew: pronouns keep the creature, are there on reopening, and clearing them leaves the row as it was', async () => {
  const at = kept(hag)
  const pronouns = () => screen.findByLabelText('pronouns')
  fireEvent.click(screen.getByRole('button', { name: 'Add a template to Marsh Hag' }))
  fireEvent.change(await pronouns(), { target: { value: 'she/her' } })
  await waitFor(() => assert.equal(at.row.ref.modifications?.[0].instance_overrides.pronouns, 'she/her'))
  assert.equal(at.row.ref.json, hag.ref.json)
  assert.equal(at.row.ref.base, undefined)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add a template to Marsh Hag' }))
  assert.equal((await pronouns()).value, 'she/her')
  fireEvent.change(await pronouns(), { target: { value: '' } })
  await waitFor(() => assert.deepEqual(at.row.ref, hag.ref))
})

test('a homebrew creature with no edition or alignment gets the module’s edition', async () => {
  const { creature_type } = block.stat_block
  const traits = creature_type.traits.filter((t) => !t.classes?.includes('alignment'))
  assert.notEqual(traits.length, creature_type.traits.length)
  const json = { ...hag.ref.json, stat_block: { ...block.stat_block, creature_type: { ...creature_type, traits } } }
  render(<EditionContext.Provider value="legacy">{own({ monster: { ...hag, ref: { json } }, onUpdate: async () => {} })}</EditionContext.Provider>)
  fireEvent.click(screen.getByRole('button', { name: 'Add a template to Marsh Hag' }))
  await templateSearch()
  await pressElite()
  await waitFor(() => assert.equal(replayed.at(-1)?.steps.length, 1))
  assert.equal(replayed.at(-1).base.json.edition, 'legacy')
})

// The request cap: a changed homebrew creature is in the encounter twice.
test('a homebrew change that makes the encounter too big is told, and the original is saved again', async () => {
  const was = room.content
  room.content = [{ id: 'a', type: 'monster', monster: hag }]
  try {
    await openRoom()
    await edit()
    refusals = [[413, 'this is too big to save']]
    await pressElite()
    await screen.findAllByText(/this is too big to save/) // the editor and the page
    await waitFor(() => assert.equal(saves.length, 1), { timeout: 3000 })
    await waitFor(() => assert.equal(screen.getByTestId('save-state').textContent, 'Saved'))
    assert.deepEqual(saves[0].content[0].monster.ref, hag.ref)
    assert.equal(saves[0].content[0].monster.lab_record, undefined)
  } finally {
    room.content = was
  }
})

test('a homebrew creature that lacks numbers says which, once it has a name or a level', () => {
  const withBlock = (stat_block, name = 'Hag') => ({ ...hag, ref: { json: { name, stat_block } } })
  const note = () => screen.queryByTestId('lab-gap')?.textContent
  const show1 = (row, props = { onUpdate: async () => {} }) => {
    cleanup()
    render(own({ monster: row, ...props }))
    if (!screen.queryByLabelText('custom creature name')) show()
    assert.equal(screen.queryByRole('button', { name: /^Add a template|^Edit creature/ }), null)
  }
  show1(withBlock({}, ''))
  assert.equal(note(), undefined)
  show1(withBlock({}))
  assert.match(note(), /Missing: level, AC, HP and more\./)
  const { ac, saves, ...defense } = entry.stat_block.defense // eslint-disable-line no-unused-vars
  show1(withBlock({ ...entry.stat_block, defense }))
  assert.match(note(), /Missing: AC, saves\./)
  show1(withBlock(entry.stat_block, ' '))
  assert.match(note(), /Missing: name\./)
  show1({ ...hag, ref: { json: { ...hag.ref.json, text: 'x'.repeat(95 * 1024) } } })
  assert.match(note(), /too big/)
  show1(withBlock({}), {})
  assert.equal(note(), undefined, 'a table row has no editor')
  show1(withBlock({}), { onUpdate: async () => {}, disabled: true })
  assert.equal(note(), undefined, 'nor has a released encounter')
})

test('a pasted creature that lacks a part still draws', async () => {
  for (const part of ['senses', 'offense', 'creature_type', 'defense']) {
    const { [part]: _, ...stat_block } = block.stat_block
    render(own({ monster: { ...hag, ref: { json: { ...hag.ref.json, stat_block } } }, onUpdate: async () => {} }))
    if (!level()) show()
    assert.ok(document.querySelector('.Monster'), part)
    cleanup()
  }
})

// 6rxs.6
const bare = { ...hag, ref: { json: { 'game-obj': 'Monsters', type: 'creature', name: 'Bog Thing', schema_version: 1.4, sources: [], stat_block: { type: 'stat_block', name: 'Bog Thing', creature_type: { level: 3 }, defense: { hitpoints: [{ hp: 77 }] } } } } }
const roads = () => screen.queryByRole('group', { name: /^Start from a road map/ })
const paste = () => screen.queryByRole('button', { name: 'paste a stat block (JSON)' })
const soldier = () => within(roads()).getByRole('button', { name: /^Soldier/ })

test('a row with a name, level and HP starts from a road map: saved at once, open in the editor, and again later', async () => {
  let at
  const onUpdate = async (fn) => { at.row = fn(at.row); at.view.rerender(at.draw()) }
  at = { row: { ...bare, adjustment: 'weak' } }
  at.draw = () => <EditionContext.Provider value="legacy">{own({ monster: at.row, onUpdate })}</EditionContext.Provider>
  at.view = render(at.draw())
  show()
  soldier().focus()
  fireEvent.click(soldier())
  assert.equal(document.activeElement, soldier(), 'kept while it builds')
  await screen.findByRole('button', { name: 'Done' })
  await waitFor(() => assert.equal(document.activeElement, screen.getByLabelText('Name')))
  assert.equal(document.querySelector('.lab.unfolded'), null, 'as Edit creature opens it')
  assert.equal(at.row.adjustment, 'none', 'the numbers are the road map’s own')
  assert.equal(at.row.lab_record.base, null)
  assert.deepEqual(at.row.lab_record.steps.map((s) => s.kind), ['roadmap', 'set'])
  assert.deepEqual([at.row.lab_record.steps[0].params.level, at.row.lab_record.steps[0].params.edition], [3, 'legacy'])
  assert.deepEqual(Object.keys(at.row.ref), ['json'])
  assert.equal(at.row.ref.json.stat_block.defense.hitpoints[0].hp, 77)
  assert.equal(at.row.ref.json.name, 'Bog Thing')
  assert.equal(level(), null)
  const thrown = []
  const onError = (e) => thrown.push(e.message)
  window.addEventListener('error', onError)
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  window.removeEventListener('error', onError)
  assert.deepEqual(thrown, [])
  await screen.findByRole('button', { name: 'Edit creature' }) // the card stays open
  assert.equal(level(), null, 'the Lab has its level now')
  await waitFor(() => assert.equal(screen.getByRole('button', { name: 'Edit creature' }).disabled, false))
  await edit()
  await pressElite()
  await waitFor(() => assert.equal(at.row.lab_record.steps.length, 3))
  assert.equal(at.row.lab_record.base, null)
})

test('a road map isn’t offered where it would drop something, or without a name and a level in the book’s tables', () => {
  const block = bare.ref.json.stat_block
  const see = (stat_block, name = 'Bog Thing') => {
    cleanup()
    render(own({ monster: { ...bare, ref: { json: { ...bare.ref.json, name, stat_block } } }, onUpdate: async () => {} }))
    if (!screen.queryByLabelText('custom creature name')) show()
    return screen.getByTestId('lab-gap').textContent
  }
  assert.match(see(block), /road map at level 3/)
  for (const said of [see({ ...block, creature_type: { level: 25 } }), see({ ...block, creature_type: {} }), see(block, ' ')]) {
    assert.match(said, /Give it a name and a level from −1 to 24/)
    assert.equal(roads(), null)
  }
  assert.match(see({ ...block, senses: { perception: { value: 5 } } }), /build it in Monster Lab/)
  assert.equal(roads(), null)
})

test('while a road map is made the fields wait; if it can’t be, the row stays and says why', async () => {
  let open
  gate = new Promise((done) => { open = done })
  const at = kept(bare)
  show()
  assert.ok(paste())
  fireEvent.click(soldier())
  await waitFor(() => assert.equal(level().matches(':disabled'), true))
  assert.equal(paste(), null)
  assert.deepEqual([soldier().disabled, soldier().getAttribute('aria-disabled')], [false, 'true'], 'it keeps the focus (40s65)')
  assert.equal(within(roads()).getByRole('button', { name: /^Brute/ }).disabled, true)
  const asks = () => asked.filter((u) => u.includes('/api/ml/replay')).length
  await waitFor(() => assert.equal(asks(), 1))
  fireEvent.click(soldier())
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(asks(), 1, 'pressed again, it does nothing')
  refusal = 400
  gate = null
  cleanup()
  open()
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(at.row, bare, 'a row that has closed isn’t changed')
  const again = kept(bare)
  show()
  soldier().focus()
  fireEvent.click(soldier())
  await within(roads()).findByRole('alert')
  assert.equal(document.activeElement, soldier())
  assert.equal(again.row, bare)
  assert.equal(level().matches(':disabled'), false)
  refusal = 'stuck'
  fireEvent.click(soldier())
  await within(roads()).findByText(/the rules are down/)
  assert.equal(again.row, bare)
  refusal = null
  fireEvent.click(soldier())
  assert.equal(within(roads()).queryByRole('alert'), null, 'gone while it tries again')
  await screen.findByRole('button', { name: 'Done' })
})

test('a road map’s creature that the server refuses gives the row back as it was, a change made meanwhile too', async () => {
  for (const change of [false, true]) {
    const was = { ...bare, adjustment: 'weak' }
    const at = { row: was, undone: 0 }
    const refuse = []
    const draw = () => own({ monster: at.row, onUpdate: (fn, undo) => {
      at.row = fn(at.row)
      if (undo) at.undone++
      at.view.rerender(draw())
      return undo ? Promise.resolve() : new Promise((_, no) => refuse.push(no))
    } })
    at.view = render(draw())
    show()
    fireEvent.click(soldier())
    await screen.findByRole('button', { name: 'Done' })
    if (change) {
      fireEvent.change(await screen.findByLabelText('pronouns'), { target: { value: 'it' } })
      assert.equal(refuse.length, 2)
    }
    if (!change) document.activeElement.blur() // on the page, as after a click on nothing
    for (const no of refuse) no(Object.assign(new Error('too big'), { status: 413 })) // together, as the store does
    await waitFor(() => assert.equal(at.undone, change ? 2 : 1))
    assert.deepEqual(at.row, was)
    await waitFor(() => assert.equal(level().matches(':disabled'), false))
    assert.equal(document.activeElement, soldier())
    fireEvent.click(screen.getByRole('button', { name: /^hide stat block/ }))
    assert.equal(roads(), null)
    show()
    assert.notEqual(document.activeElement, soldier(), 'taken back once only')
    cleanup()
  }
})

test('the editor opening, or a refused save closing it, leaves the focus with a GM who has moved on (40s65)', async () => {
  const at = {}
  let refuse
  const draw = () => <><input aria-label="elsewhere" />{own({ monster: at.row, onUpdate: (fn, undo) => {
    at.row = fn(at.row)
    at.view.rerender(draw())
    return undo ? Promise.resolve() : new Promise((_, no) => { refuse = no })
  } })}</>
  const elsewhere = () => screen.getByLabelText('elsewhere')
  const start = async () => {
    at.row = bare
    at.view = render(draw())
    show()
    fireEvent.click(soldier())
  }
  await start()
  elsewhere().focus()
  await screen.findByLabelText('pronouns')
  assert.equal(document.activeElement, elsewhere())
  refuse(new Error('too big'))
  await waitFor(() => assert.ok(soldier()))
  assert.equal(document.activeElement, elsewhere())
  cleanup()

  // Done, then another row's editor: it isn't this row's to leave.
  await start()
  await screen.findByLabelText('pronouns')
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  await screen.findByRole('button', { name: 'Edit creature' })
  const other = document.body.appendChild(document.createElement('div'))
  other.className = 'lab'
  const field = other.appendChild(document.createElement('input'))
  field.focus()
  refuse(new Error('too big'))
  await waitFor(() => assert.ok(soldier()))
  assert.equal(document.activeElement, field)
  other.remove()
})

test('on a touch screen the editor opens with the focus on Done, as a field would bring up the keyboard (40s65)', async () => {
  const real = window.matchMedia
  window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} })
  try {
    const at = { row: bare }
    const draw = () => own({ monster: at.row, onUpdate: async (fn) => { at.row = fn(at.row); at.view.rerender(draw()) } })
    at.view = render(draw())
    show()
    fireEvent.click(soldier())
    await screen.findByLabelText('pronouns')
    assert.equal(document.activeElement, screen.getByRole('button', { name: 'Done' }))
  } finally {
    window.matchMedia = real
  }
})
