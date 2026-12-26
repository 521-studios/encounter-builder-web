import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { Profiler } from 'react'
import { readFileSync } from 'node:fs'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore, store } from '../store/store.js'
import { setAnon } from '../api/anon.js'
import { moduleContext } from '../context.js'

// cs7c/37q1: a rune, spell or Monster Lab pick that answers late changes only its own item, as
// the encounter is by then. Later edits stay, whether its view was closed, reopened or neither.
const realFetch = globalThis.fetch
const realConfirm = window.confirm
afterEach(() => {
  cleanup()
  resetStore()
  setAnon(false)
  globalThis.fetch = realFetch
  window.confirm = realConfirm
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)), json: async () => obj })
const SCROLL = { name: 'Magic Scroll', stat_block: { spell_slots: { holder: 'scroll' } } }
const HELD = { ...SCROLL, stat_block: { spell_slots: { holder: 'scroll', spell: { name: 'Mending', rank: 1 } } } }
const GOBLIN = { ...JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url))), name: 'Goblin Warrior' }
const scroll = () => ({ ref: { game_id: 'scroll' }, qty: 1 })
const treasure = [{ id: 't1', type: 'treasure', treasure: scroll() }]
const table = [{ id: 'tb', type: 'table', table: { die: 'd6', rows: ['a', 'b'].map((text, i) => ({ min: i, max: i, text, treasure: scroll() })) } }]
const creature = [{ id: 'm1', type: 'monster', monster: { ref: { game_id: 'gob' }, count: 1, adjustment: 'none', nickname: '', loadout: [scroll()] } }]

async function open(content) {
  const context = moduleContext({ id: 'c1', name: 'M' }) // a table's rows are edited in a module
  let saved = { id: 'e1', name: 'A1', status: 'draft', room_type: 'combat', exits: [], content }
  let finish
  const applied = [] // unanswered template applies
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (/\/templates\/apply$/.test(u)) {
      const { creature, template } = JSON.parse(init.body)
      const name = `${creature.name} ${template ? '+tweak' : '+Elite'}`
      const part = (k, v) => `--b\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${JSON.stringify(v)}\r\n`
      return new Promise((done) => applied.push((ok = true) => done({ ok, status: 200, text: async () => `${part('patches', { applied_patches: [] })}${part('creature', { ...creature, name })}--b--` })))
    }
    if (/type=monster_templates/.test(u)) return res({ results: [{ game_id: 'elite', name: 'Elite' }], total: 1 })
    if (/\/apply\//.test(u)) return new Promise((done) => (finish = () => done(res({ item: HELD, applied: 'Mending', patches: [] }))))
    if (/\/creatures\/[^/]+\/ref/.test(u)) return new Promise((done) => (finish = () => done(res({ game_id: 'lab:lab1', version: 1 }))))
    if (/\/api\/ml\/search/.test(u)) return res({ creatures: [{ id: 'lab1', name: 'Lab Goblin', level: 1 }] })
    if (/\/eligible/.test(u)) return res({ item: SCROLL, spells: { holder: 'scroll' } })
    if (/suggest/.test(u) && /monster/.test(u)) return res([{ game_id: 'gob', name: 'Goblin Warrior', type: 'monsters', level: 1 }])
    if (/suggest/.test(u)) return res([{ game_id: 'mending', name: 'Mending', type: 'spells', level: 1 }])
    if (init.method === 'PUT') return res((saved = { ...JSON.parse(init.body), id: 'e1', status: 'draft' }))
    if (u.endsWith('/encounters/e1')) return res(saved)
    if (u.endsWith('/encounters')) return res([saved])
    if (u.endsWith('/chapters')) return res([])
    if (u.endsWith('/settings')) return res({ party_level: 1, party_size: 4 })
    if (/\/api\/pfsrd2\//.test(u)) return res(/scroll/.test(u) ? SCROLL : GOBLIN)
    return res({})
  }
  window.confirm = () => true
  // onShow runs once, as React puts the rows on the page and before its passive effects.
  const view = (onShow) => {
    const onRender = () => {
      if (!onShow || !screen.queryByTestId('encounter-content')) return
      const go = onShow
      onShow = null
      go()
    }
    return render(<Profiler id="editor" onRender={onRender}><EncounterEditor campaignId={context.id} context={context} encounterId="e1" onClose={() => {}} /></Profiler>)
  }
  let shown = view()
  await screen.findByTestId('encounter-content')
  return {
    // Answer the next template or tweak apply.
    applyNext: async (ok) => {
      await waitFor(() => assert.ok(applied.length))
      await act(async () => { applied.shift()(ok); await new Promise((r) => setTimeout(r, 10)) })
    },
    saved: async () => {
      await act(async () => store.encounters.flush(context.id, 'e1'))
      return saved.content
    },
    // Start adding Mending to the nth item on the page; it stays unanswered until finish().
    addSpell: async (n = 0) => {
      await waitFor(() => assert.ok(screen.getAllByTestId('customize-item')[n]))
      fireEvent.click(screen.getAllByTestId('customize-item')[n])
      await waitFor(() => assert.ok(document.querySelector('.ItemSlotPicker__spell-input')))
      fireEvent.change(document.querySelector('.ItemSlotPicker__spell-input'), { target: { value: 'mending' } })
      fireEvent.click(await screen.findByTestId('apply-spell'))
      await waitFor(() => assert.ok(finish))
    },
    // The spell answers; then what was saved. A view reloading its item applies the spell again.
    finish: async () => {
      await act(async () => finish())
      await act(async () => new Promise((r) => setTimeout(r, 30)))
      await act(async () => store.encounters.flush(context.id, 'e1'))
      return saved.content
    },
    answer: () => act(async () => { finish(); await new Promise((r) => setTimeout(r, 30)) }),
    tabs: async () => {
      fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
      fireEvent.click(screen.getByRole('tab', { name: 'Encounter' }))
      await screen.findByTestId('encounter-content')
    },
    released: async () => {
      shown.unmount()
      await act(async () => store.encounters.flush(context.id, 'e1'))
      resetStore()
      saved = { ...saved, status: 'released' }
      shown = view()
      await screen.findByTestId('encounter-content')
    },
    reopen: async (onShow) => {
      shown.unmount()
      await act(async () => new Promise((r) => setTimeout(r, 20)))
      shown = view(onShow)
      await screen.findByTestId('encounter-content')
    },
  }
}
const spells = (t) => t?.ref?.modifications?.length || 0
const qty = () => document.querySelector('.treasure-controls input[type=number]')

for (const how of ['tabs', 'reopen']) {
  test(`a spell that lands after its view was closed and opened again (${how}) keeps the edits made since, and shows`, async () => {
    const e = await open(treasure)
    await e.addSpell()
    await e[how]()
    fireEvent.change(qty(), { target: { value: '5' } })
    const [t] = await e.finish()
    assert.deepEqual([t.treasure.qty, spells(t.treasure)], [5, 1])
    await e.answer() // the open view reads the item again
    await waitFor(() => assert.match(document.querySelector('.treasure-line-wrap').textContent, /Mending/))
  })

  test(`a table row's late spell keeps the row's new text (${how})`, async () => {
    const e = await open(table)
    await e.addSpell(1)
    await e[how]()
    fireEvent.change(screen.getByLabelText('row 2 text'), { target: { value: 'EDITED' } })
    const rows = (await e.finish())[0].table.rows
    assert.deepEqual(rows.map((r) => [r.text, spells(r.treasure)]), [['a', 0], ['EDITED', 1]])
  })
}

test('an item changed after its view was opened again stays changed when the old spell lands', async () => {
  const e = await open(treasure)
  await e.addSpell()
  await e.reopen()
  fireEvent.click(screen.getByText('change item'))
  const [t] = await e.finish()
  assert.equal(spells(t?.treasure), 0)
  assert.ok(document.querySelector('.item-search'))
})

test("a rune landing on hidden equipment keeps the creature's new count", async () => {
  const e = await open(creature)
  fireEvent.click(await screen.findByRole('button', { name: /^equipment/ }))
  await e.addSpell()
  fireEvent.click(screen.getByRole('button', { name: 'hide equipment' }))
  fireEvent.change(screen.getByLabelText(/^count/), { target: { value: '3' } })
  const [m] = await e.finish()
  assert.deepEqual([m.monster.count, spells(m.monster.loadout[0])], [3, 1])
})

test('equipment removed or changed while its rune is being added stays that way (37q1)', async () => {
  for (const act_ of ['remove', 'change item']) {
    const e = await open(creature)
    fireEvent.click(await screen.findByRole('button', { name: /^equipment/ }))
    await e.addSpell()
    fireEvent.click([...document.querySelectorAll('.loadout-controls button')].find((b) => b.textContent === act_))
    const [m] = await e.finish()
    assert.deepEqual(m.monster.loadout || [], [], act_)
    cleanup()
    resetStore()
  }
})

test('an edit made the moment an encounter is opened again is kept', async () => {
  const e = await open(table)
  await e.addSpell(1)
  await e.reopen(() => {
    // A plain event: fireEvent would run the effects first.
    const box = screen.getByLabelText('row 1 text')
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set.call(box, 'QUICK')
    box.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  fireEvent.click(screen.getByRole('button', { name: 'Remove row 2' }))
  assert.deepEqual((await e.finish())[0].table.rows.map((r) => [r.text, spells(r.treasure)]), [['QUICK', 0]])
})

test('a Monster Lab creature that loads late never replaces one picked since, or a removed row (37q1)', async () => {
  for (const since of ['pick', 'remove', 'nothing']) {
    const e = await open([{ id: 'm1', type: 'monster', monster: { ref: { game_id: '' }, count: 1, adjustment: 'none', nickname: '', loadout: [] } }])
    fireEvent.click(await screen.findByTestId('monster-source-lab'))
    fireEvent.change(document.querySelector('.LabCreatureSearch input'), { target: { value: 'gob' } })
    fireEvent.click(await screen.findByText(/Lab Goblin/))
    await screen.findByTestId('lab-pick-state')
    await e.tabs()
    if (since === 'remove') fireEvent.click(screen.getByRole('button', { name: 'Remove monster' }))
    if (since === 'pick') {
      fireEvent.change(document.querySelector('.CreatureSearch input'), { target: { value: 'gob' } })
      fireEvent.click(await screen.findByText(/Goblin Warrior/))
    }
    const content = await e.finish()
    assert.deepEqual(content.map((c) => c.monster.ref.game_id), { pick: ['gob'], remove: [], nothing: ['lab:lab1'] }[since], since)
    cleanup()
    resetStore()
  }
})

// A creature's stat tweaks go on again over a new template, so MonsterView saves twice.
test("a template added to a creature with stat tweaks saves the tweaked creature, its view open or closed", async () => {
  const ov = { instance_overrides: { pronouns: '', alignment: '', initiative: '', tweaks: [{ stat: 'AC', delta: 2 }] } }
  const monster = { ref: { base: { game_id: 'gob' }, modifications: [ov], json: GOBLIN }, count: 1, adjustment: 'none', nickname: '', loadout: [] }
  for (const close of [null, 'before the template', 'before the tweaks']) {
    const e = await open([{ id: 'tb', type: 'table', table: { die: 'd6', rows: [{ min: 1, max: 1, text: 'a', monster }] } }])
    fireEvent.click(await screen.findByRole('button', { name: /^show stat block/ }))
    await e.applyNext()
    await screen.findByRole('option', { name: 'Elite' })
    fireEvent.change(screen.getByTestId('template-select'), { target: { value: 'elite' } })
    if (close === 'before the template') await e.tabs()
    await e.applyNext()
    if (close === 'before the tweaks') await e.tabs()
    await e.applyNext()
    const { ref } = (await e.saved())[0].table.rows[0].monster
    assert.deepEqual([ref.json.name, ref.modifications.length], ['Goblin Warrior +Elite +tweak', 2], String(close))
    cleanup()
    resetStore()
  }
})

test('a spell that lands after the encounter was released changes nothing', async () => {
  const e = await open(treasure)
  await e.addSpell()
  await e.released()
  assert.equal(spells((await e.finish())[0].treasure), 0)
})

test('a template that lands on a creature without tweaks after its view was closed is saved', async () => {
  const monster = { ref: { game_id: 'gob' }, count: 1, adjustment: 'none', nickname: '', loadout: [] }
  const e = await open([{ id: 'tb', type: 'table', table: { die: 'd6', rows: [{ min: 1, max: 1, text: 'a', monster }] } }])
  fireEvent.click(await screen.findByRole('button', { name: /^show stat block/ }))
  await screen.findByRole('option', { name: 'Elite' })
  fireEvent.change(screen.getByTestId('template-select'), { target: { value: 'elite' } })
  await e.tabs()
  await e.applyNext()
  assert.equal((await e.saved())[0].table.rows[0].monster.ref.json?.name, 'Goblin Warrior +Elite')
})

const creatureTable = (monster) => [{ id: 'tb', type: 'table', table: { die: 'd6', rows: [{ min: 1, max: 1, text: 'a', monster: { count: 1, adjustment: 'none', nickname: '', loadout: [], ...monster } }] } }]
const showBlock = async () => fireEvent.click(await screen.findByRole('button', { name: /^show stat block/ }))
const addElite = async () => {
  await screen.findByRole('option', { name: 'Elite' })
  fireEvent.change(screen.getByTestId('template-select'), { target: { value: 'elite' } })
}
const names = (ref) => (ref.modifications || []).map((m) => m.template_name || m.instance_overrides.pronouns)

test('a template is saved when its view was closed and the tweaks then fail', async () => {
  const ov = { instance_overrides: { pronouns: 'it', alignment: '', initiative: '', tweaks: [{ stat: 'AC', delta: 2 }] } }
  const e = await open(creatureTable({ ref: { base: { game_id: 'gob' }, modifications: [ov], json: GOBLIN } }))
  await showBlock()
  await e.applyNext()
  await addElite()
  await e.tabs()
  await e.applyNext()
  await e.applyNext(false)
  const { ref } = (await e.saved())[0].table.rows[0].monster
  assert.deepEqual([names(ref), ref.json.name], [['Elite', 'it'], 'Goblin Warrior +Elite'])
})

test('a stat block opened again before the template lands shows it, and the next edit keeps it', async () => {
  const e = await open(creatureTable({ ref: { game_id: 'gob' } }))
  await showBlock()
  await addElite()
  await e.tabs()
  await showBlock()
  await screen.findByRole('option', { name: 'Elite' })
  await e.applyNext()
  await e.applyNext() // it loads again, with the template on
  await waitFor(() => assert.equal(screen.getAllByTestId('template-tag').length, 1))
  fireEvent.change(await screen.findByLabelText('pronouns'), { target: { value: 'she' } })
  assert.deepEqual(names((await e.saved())[0].table.rows[0].monster.ref), ['Elite', 'she'])
})

test('a template still being added when another one lands from outside says it was not added', async () => {
  const e = await open(creatureTable({ ref: { game_id: 'gob' } }))
  await showBlock()
  await addElite()
  await e.tabs()
  await showBlock()
  await addElite()
  await e.applyNext() // the first view's
  await e.applyNext() // the second view's, made without it
  await e.applyNext() // the load
  await screen.findByText(/^Could not add the Elite template/)
  assert.equal(screen.getAllByTestId('template-tag').length, 1)
  assert.deepEqual(names((await e.saved())[0].table.rows[0].monster.ref), ['Elite'])
})
