import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { moduleContext, runContext } from '../context.js'
import { resetStore } from '../store/store.js'
import { resetPartyTreasure } from '../partyTreasure.js'
import { fillEntryIds, forgetEntryIds } from '../entryIds.js'

// fdh8c: someone who can only read gets text, never a greyed field, and every filled-in value is in it.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  globalThis.fetch = realFetch
})
const item = (name, value_cp) => ({ json: { name, value_cp } })
const wight = { json: { name: 'Bog Wight', stat_block: { creature_type: { level: 2 } } } }
const room = {
  id: 'e1', name: 'Gate', status: 'prepared', chapter_id: 'c1', room_type: 'combat', party_level: 3, notes: 'It waits **below**.', repeats: 'nightly', printed_threat: 'low', treasure_bundles: 4,
  variants: [{ id: 'v1', name: 'Night', kind: 'subtier', default: true }, { id: 'v2', name: 'Day', kind: 'condition' }],
  preconditions: [{ after_encounter_id: 'e2', note: 'the bell has rung' }, { note: 'at dusk' }, {}],
  exits: [{ to_encounter_id: 'e2', label: 'north door', kind: 'locked', secret: true, skill: 'Thievery', dc: 18 }, { label: 'Exterior' }, { to_encounter_id: 'gone' }],
  content: [
    { id: 'c', type: 'monster', monster: { ref: wight, count: 2, loadout: [] } },
    { id: 'o', type: 'object', object: { name: 'Grate', hardness: 0, hp: 36, bt: 18, text: 'Rusted **shut**.' } },
    { id: 'r1', type: 'resolution', resolution: { name: 'Bribe it', note: 'It wants its ring.', replaces_combat_xp: true } },
    { id: 'k', type: 'clue', clue: { name: 'Ring', text: 'Engraved.', check: { skill: 'Society', dc: 15 }, after: ['e2', 'e1'] } },
    { id: 'tb', type: 'table', table: { name: 'Drifts', die: 'd4', rows: [{ min: 1, max: 2, text: 'A rat' }, { min: 3, max: 4, monster: { ref: wight, count: 1 } }] } },
    { id: 's', type: 'subsystem', subsystem: { name: 'Drain it', kind: 'chase', thresholds: [{ points: 2, text: 'It falls.' }] } },
    { id: 'p', type: 'pool', pool: { name: 'Third step', gate: { skill: 'Perception', dc: 18 } } },
    { id: 'e', type: 'coin', coin: { gp: 12, sp: 5 } },
    { id: 't', type: 'treasure', treasure: { ref: item('Wet ring', 3000), qty: 2, sale_class: 'normal', state: 'destroyed', masked: true, mask_label: 'Odd ring', identify_dc: 15, from_creature: 'c:1', value_tiers: { success: 3000, crit_failure: 0 }, value_degree: 'success' } },
    { id: 'x', type: 'xp_award', xp_award: { amount: 30, reason: 'peace' }, if_resolved: ['r1'] },
    { id: 'w', type: 'reward', reward: { kind: 'ally', label: 'The wight', description: 'It **helps**.' }, only_in: ['v2'] },
  ],
}
const sent = []
async function open(context, enc = room, onOpenEncounter) {
  sent.length = 0
  const res = (o) => ({ ok: true, status: 200, text: async () => JSON.stringify(o) })
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if ((init.method || 'GET') !== 'GET') sent.push(u)
    if (u.endsWith('/encounters/e1')) return res(enc)
    if (u.endsWith('/encounters')) return res([enc, { id: 'e2', name: 'Bell Room', content: [], exits: [{ to_encounter_id: 'e1', label: 'stairs' }] }])
    return res(u.endsWith('/chapters') ? [{ id: 'c1', name: 'One' }] : {})
  }
  render(<EncounterEditor campaignId={context.id} context={context} encounterId="e1" onOpenEncounter={onOpenEncounter} />)
  await screen.findByRole('heading', { name: 'Gate' })
}
const reader = () => moduleContext({ id: 'm1', name: 'M', access: 'read' })
const row = (id) => document.getElementById(`content-item-${id}`).textContent.replaceAll('\n', '')
const fields = () => [...document.querySelectorAll('.editor :is(input, select, textarea)')].map((e) => e.getAttribute('aria-label'))
const facts = () => Object.fromEntries([...document.querySelectorAll('.facts dt')].map((e) => [e.textContent, e.nextSibling.textContent]))

test('a room shared to read is text, with every value and no empty ones', async () => {
  const opened = []
  await open(reader(), room, (id) => opened.push(id))
  assert.deepEqual(fields(), ['variant'])
  assert.match(row('o'), /^Grate — OBJECTHardness 0, HP 36 \(BT 18\)Rusted shut\.$/)
  assert.equal(row('r1'), 'Bribe it — RESOLUTIONIt wants its ring.Its awards replace the combat XP.')
  await waitFor(() => assert.equal(row('k'), 'Ring — CLUESociety DC 15 · needs Bell Room firstEngraved.'))
  assert.match(row('tb'), /Driftsd4Result1–2A rat3–4.*Bog Wight/)
  assert.equal(row('s'), 'Drain it — CHASEAtOutcome2It falls.') // no tally, and nothing reached
  assert.equal(row('p'), 'Third step — found by Perception DC 18')
  assert.equal(row('e'), 'Coin 12 gp, 5 sp')
  assert.match(row('t'), /^2 × Wet ring — 30 gp eachPlayers see: Odd ring \(identify DC 15\)Sells at half \(item\) · from Bog Wight #1Worth by result: success 30 gp, critical failure 0 gpCheck result: success, 30 gp each$/)
  assert.equal(row('x'), '30 XP: peaceEarned if: Bribe it')
  assert.match(row('w'), /^The wight — ALLYIt helps\.Only in Day$/)

  fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
  assert.deepEqual(facts(), {
    Chapter: 'One', 'Room type': 'Combat', 'Happens after': 'Bell Room: the bell has rungat dusk', Repeats: 'nightly', 'Printed threat': 'Low',
    Variants: 'Night (subtier, default)Day (condition)', 'Treasure bundles': '4', 'Expected party': 'Level 3, 4 PCs',
  })
  assert.equal(screen.getByText('below').localName, 'strong')
  assert.deepEqual(fields(), [])

  fireEvent.click(screen.getByRole('tab', { name: 'Exits' }))
  assert.deepEqual(screen.getAllByTestId('exit').map((e) => e.textContent), ['Bell Room: north door · locked · secret · Thievery DC 18', 'Exterior', '(deleted encounter)'])
  assert.equal(screen.getByTestId('exits-incoming').textContent, 'Ways inBell Room: stairs · two-way')
  fireEvent.click(screen.getAllByRole('button', { name: 'Bell Room' }).at(-1))
  assert.deepEqual(opened, ['e2'])
})

test('nothing filled in, nothing said', async () => {
  await open(reader(), { id: 'e1', name: 'Gate', status: 'prepared', content: [], exits: [] })
  assert.deepEqual(facts(), { 'Room type': 'Combat', 'Expected party': 'Level 1, 4 PCs' })
})

test('a reader may preview another variant, and nothing is saved', async () => {
  await open(reader())
  const off = () => [...document.querySelectorAll('[data-off-variant]')].map((e) => e.id)
  assert.deepEqual(off(), ['content-item-w'])
  fireEvent.change(screen.getByLabelText('variant'), { target: { value: 'v2' } })
  assert.equal(screen.getByLabelText('variant').value, 'v2')
  assert.deepEqual(off(), [])
  await new Promise((r) => setTimeout(r, 900)) // past the autosave
  assert.deepEqual(sent, [])
})

test('a released room says how it went, and what was not earned', async () => {
  await open(runContext({ id: 'r1', name: 'Tuesday', module_id: 'm1' }), { ...room, status: 'released', closeout_notes: 'They ran.', kills: { 'c:2': { killed: true } }, points: { s: 2 }, rolled: { tb: [{ id: 'q', value: 3 }] } })
  assert.deepEqual(fields(), [])
  assert.match(screen.getByTestId('resolution-ticks').textContent, /^How it ended: Fought\. \d+ XP\.Didn’t happen: Bribe it\. It wants its ring\. Its awards replace the combat XP\.$/)
  assert.equal(screen.getByTestId('closeout-notes').textContent, 'Close-out notes: They ran.')
  assert.equal(screen.getByTestId('read-variant').textContent, 'Played as Night')
  assert.match(row('c'), /Killed: #2 of 2/)
  assert.match(row('k'), /Not found/)
  assert.match(row('tb'), /3–4Bog Wight/)
  assert.match(row('tb'), /Rolled 3–4.*Not killed/)
  assert.match(row('s'), /Points 2.*It falls\. \(reached\)/)
  assert.match(row('t'), /destroyed.*0 of 2 released/)
  assert.equal(row('x'), '30 XP: peaceNot earned: needed Bribe it')
})

test('a fight that was talked down is said the other way round', async () => {
  await open(runContext({ id: 'r1', name: 'Tuesday', module_id: 'm1' }), { ...room, status: 'released', resolutions: ['r1'] })
  assert.match(screen.getByTestId('resolution-ticks').textContent, /^How it ended: Bribe it\. 30 XP instead of the fight’s \d+\.Bribe it: It wants its ring\. Its awards replace the combat XP\.Didn’t happen: The fight\. $/)
  assert.equal(row('x'), '30 XP: peace')
})

test('a quantity of none, an ending from another variant or a deleted one, and a row whose creature has not loaded', async () => {
  const id = 'a'.repeat(32)
  const content = [
    { id: 't', type: 'treasure', treasure: { ref: item('Ring', 3000), qty: 0, sale_class: 'normal', state: 'intact' } },
    { id: 'r', type: 'resolution', resolution: { name: 'Bribe it' }, only_in: ['v2'] },
    { id: 'x', type: 'xp_award', xp_award: { amount: 30 }, if_resolved: ['r'] },
    { id: 'y', type: 'xp_award', xp_award: { amount: 10 }, if_resolved: ['deleted'] },
    { id: 'f', type: 'xp_award', xp_award: { amount: 5 }, if_resolved: ['fought'] },
    { id: 'n', type: 'xp_award', xp_award: { amount: 1 }, if_resolved: [] },
    { id: 'tb', type: 'table', table: { die: 'd4', rows: [{ min: 1, max: 2, monster: { ref: { game_id: id }, count: 1 } }, { min: 3, max: 4, treasure: { ref: { game_id: id }, qty: 1 } }] } },
  ]
  await open(reader(), { ...room, content })
  assert.match(row('t'), /^0 × Ring — 30 gp each/)
  assert.equal(row('x'), '30 XPEarned if: Bribe it')
  assert.equal(row('y'), '10 XPEarned if: an outcome that’s gone')
  assert.equal(row('f'), '5 XPEarned if: Fought')
  assert.equal(row('n'), '1 XP')
  cleanup()
  resetStore()
  await open(runContext({ id: 'r1', name: 'Tuesday', module_id: 'm1' }), { ...room, content, status: 'released' })
  assert.equal(row('x'), '30 XPNot earned: needed Bribe it')
  assert.match(row('tb'), /1–2A creature3–4An item/)
})

test('a released table names a row whose id two entries share, as the print sheet does', async () => {
  const content = [{ id: 'tb', type: 'table', table: { die: 'd4', rows: [{ min: 1, max: 4, monster: { ref: { game_id: 'servant' }, count: 1 } }] } }]
  const post = async () => ({ ok: true, json: async () => [{ game_id: 'servant', entry_id: null, candidates: [{ entry_id: '1', type: 'monsters', name: 'Servant' }, { entry_id: '2', type: 'npcs', name: 'Servant' }] }] })
  await fillEntryIds({ content }, { post })
  try {
    await open(runContext({ id: 'r1', name: 'Tuesday', module_id: 'm1' }), { ...room, content, status: 'released' })
    assert.match(row('tb'), /1–4Servant/)
  } finally {
    forgetEntryIds()
  }
})
