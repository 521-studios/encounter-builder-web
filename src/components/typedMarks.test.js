import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import EncounterPrintSheet from './EncounterPrintSheet.jsx'
import { ResolutionTicks } from './Resolutions.jsx'
import { ReadEnding } from './Reading.jsx'

// cktmm: text a GM can format is drawn formatted wherever it's read: in print, on the play
// cards and in the reading view, with [[room links]] resolved and line breaks kept.
afterEach(cleanup)
const t = (word) => `*${word}* line\nsee [[Bell Room]]`
const words = (kind) => ({ clue: ['clue'], resolution: ['note'], skill_check: ['crit', 'fail'], subsystem: ['rules', 'obstacle', 'threshold'], table: ['result'], notes: ['notes'] })[kind]
const content = [
  { id: 'k', type: 'clue', clue: { name: 'Ring', text: t('clue') } },
  { id: 'r', type: 'resolution', resolution: { name: 'Bribe it', note: t('note'), replaces_combat_xp: true } },
  { id: 'c', type: 'skill_check', skill_check: { skill: 'Society', dc: 15, outcomes: { crit_success: t('crit'), failure: t('fail') } } },
  { id: 's', type: 'subsystem', subsystem: { name: 'Drain it', kind: 'chase', text: t('rules'), obstacles: [{ name: 'Valve', text: t('obstacle') }], thresholds: [{ points: 2, text: t('threshold') }] } },
  { id: 'b', type: 'table', table: { name: 'Drifts', die: 'd4', rows: [{ min: 1, max: 4, text: t('result') }] } },
]
const siblings = [{ id: 'e1', name: 'Gate', content }, { id: 'e2', name: 'Bell Room', content: [] }]
const enc = { ...siblings[0], status: 'prepared', exits: [] }
const noop = () => {}
function drawn(kinds, opened) {
  assert.doesNotMatch(document.body.textContent, /\*|\[\[/)
  const expected = kinds.flatMap(words)
  assert.deepEqual([...document.querySelectorAll('em')].map((e) => e.textContent).sort(), [...expected].sort())
  assert.equal(document.querySelectorAll('.Markdown br').length, expected.length)
  const links = screen.getAllByRole('link', { name: 'Bell Room' })
  assert.equal(links.length, expected.length)
  if (!opened) return
  links.forEach((a) => fireEvent.click(a))
  assert.deepEqual(opened, expected.map(() => 'e2'))
}
const all = content.map((c) => c.type)

test('in the reading view', () => {
  const opened = []
  render(<EncounterContent content={content} released play={false} siblings={siblings} selfId="e1" onOpenEncounter={(id) => opened.push(id)} onChange={noop} onRemove={noop} />)
  drawn(all, opened)
})

test('on the play cards', () => {
  const opened = []
  const cards = content.filter((c) => ['clue', 'subsystem', 'table'].includes(c.type))
  render(<EncounterContent content={cards} play siblings={siblings} selfId="e1" onOpenEncounter={(id) => opened.push(id)} onChange={noop} onRemove={noop} onFound={noop} onPoints={noop} />)
  drawn(['clue', 'subsystem', 'table'], opened)
})

test('on how it ended, where a link opens the room and ticks nothing', () => {
  const opened = [], ticked = []
  render(<ResolutionTicks enc={enc} siblings={siblings} onOpenEncounter={(id) => opened.push(id)} onChange={(x) => ticked.push(x)} />)
  drawn(['resolution'], opened)
  assert.deepEqual(ticked, [])
  cleanup()
  render(<ReadEnding enc={enc} siblings={siblings} onOpen={noop} />)
  drawn(['resolution'])
  assert.match(document.body.textContent, /Bell Room Its awards replace the combat XP\./)
})

test('in print, with the notes', () => {
  render(<EncounterPrintSheet enc={{ ...enc, notes: t('notes') }} budget={{ roomType: 'combat', entryOf: noop }} effectiveParty={{ level: 1, size: 4 }} siblings={siblings} onClose={noop} />)
  drawn([...all, 'notes'])
})

test('a rolled result, on the card and in print', () => {
  const table = content.filter((c) => c.type === 'table')
  const rolled = { b: [{ id: 'x', value: 2 }] }
  render(<EncounterContent content={table} play rolled={rolled} siblings={siblings} selfId="e1" onOpenEncounter={noop} onChange={noop} onRemove={noop} />)
  drawn(['table', 'table'])
  assert.match(screen.getByText(/^Rolled/).textContent, /^Rolled 1–4: result line/)
  cleanup()
  render(<EncounterPrintSheet enc={{ ...enc, content: table, rolled }} budget={{ roomType: 'combat', entryOf: noop }} effectiveParty={{ level: 1, size: 4 }} siblings={siblings} onClose={noop} />)
  drawn(['table', 'table'])
  assert.match(screen.getByTestId('print-rolls').textContent, /^Rolled 1–4: result line/)
})
