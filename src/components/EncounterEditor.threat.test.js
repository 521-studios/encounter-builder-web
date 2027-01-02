import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore } from '../store/store.js'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
  document.documentElement.style.removeProperty('--app-head-h')
})
const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })
const creature = { id: 'm', type: 'monster', monster: { ref: { json: { name: 'Wyrm', stat_block: { creature_type: { level: 2 } } } }, count: 1, loadout: [] } }
const hazard = (complexity) => ({ id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Ice', hazard: { level: 0 } } }, count: 2, complexity } })
async function open(content, over = {}) {
  const enc = { id: 'e1', name: 'Den', status: 'prepared', room_type: 'combat', party_level: 1, party_size: 4, printed_threat: 'low', content: [...content, { id: 'c', type: 'coin', coin: { gp: 20 } }], exits: [], ...over }
  globalThis.fetch = async (url) => (String(url).endsWith('/encounters/e1') ? res(enc) : res(/\/(encounters|chapters)$/.test(String(url)) ? [] : {}))
  const { container } = render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await waitFor(() => assert.ok(container.querySelector('.title-input')))
  return container
}

test('3qik: a minimum threat shows in the badge and strip, with no treasure verdict, beside the book threat', async () => {
  const container = await open([creature, hazard()])
  const badge = screen.getByTestId('difficulty-badge')
  assert.match(badge.textContent, /^Low or higher, party level 1/)
  assert.equal(badge.title, '')
  assert.equal(badge.getAttribute('aria-expanded'), 'false')
  assert.equal(screen.queryByTestId('threat-why'), null)
  fireEvent.click(badge)
  assert.equal(badge.getAttribute('aria-expanded'), 'true')
  assert.deepEqual([...screen.getByTestId('threat-why').children].map((li) => li.textContent), ['60 XP + 2 hazards of unknown complexity for 4 PCs at level 1', 'Pick Simple or Complex on each hazard to count its XP', 'The book prints Low'])
  assert.equal(screen.queryByTestId('treasure-flag'), null)
  assert.equal(screen.getByTestId('printed-threat').textContent, 'Book: Low') // "Low or higher" doesn't say the same
  document.documentElement.style.setProperty('--app-head-h', '107px')
  container.querySelector('.editor-header').getBoundingClientRect = () => ({ bottom: 0, top: -240 })
  act(() => { fireEvent.scroll(window) })
  assert.match(screen.getByTestId('editor-strip').textContent, /Low\+Low or higher/)
})

test('3qik: once the GM picks, the band is plain again', async () => {
  await open([creature, hazard('simple')])
  assert.match(screen.getByTestId('difficulty-badge').textContent, /^Low, party level 1/)
  assert.ok(screen.getByTestId('treasure-flag'))
  assert.equal(screen.queryByTestId('printed-threat'), null)
})

test('3qik: nothing but an unknown hazard is "Threat unknown", in the non-combat style', async () => {
  await open([hazard()])
  const badge = screen.getByTestId('difficulty-badge')
  assert.match(badge.textContent, /^Threat unknown, party level 1/)
  assert.match(badge.className, /difficulty-badge--noncombat/)
})

test('0gok: a haunt room shows its threat and its type, but no treasure target', async () => {
  const container = await open([{ ...creature, monster: { ...creature.monster, no_xp: true } }, hazard('complex')], { room_type: 'haunt', party_size: 5 })
  const badge = screen.getByTestId('difficulty-badge')
  assert.match(badge.textContent, /^Trivial, party level 1/)
  assert.equal(screen.getByTestId('room-type-label').textContent, 'Haunt room')
  assert.equal(screen.queryByTestId('treasure-flag'), null)
  assert.match(screen.getByTestId('treasure-chip').title, /no target for haunt rooms/)
  fireEvent.click(badge)
  assert.match(screen.getByTestId('threat-why').textContent, /60 XP for 5 PCs at level 1.*Low at 4 PCs.*1 row not counted \(No XP\)/)
  assert.equal(badge.getAttribute('aria-controls'), screen.getByTestId('threat-why').id)
  fireEvent.click(screen.getByTestId('treasure-chip'))
  assert.match(screen.getByTestId('treasure-no-target').textContent, /no target for haunt rooms/)
  assert.equal(container.querySelector('.treasure-budget .treasure-chart'), null)
  assert.match(screen.getByTestId('budget-flags').textContent, /1 row not counted \(No XP\)/)
})

test('0gok: an empty hazard room and a social room keep their plain type badge', async () => {
  await open([], { room_type: 'hazard' })
  assert.equal(screen.getByTestId('difficulty-badge').textContent, 'Hazard')
  assert.equal(screen.getByTestId('difficulty-badge').tagName, 'SPAN')
  cleanup(); resetStore()
  await open([creature], { room_type: 'social' })
  assert.equal(screen.getByTestId('difficulty-badge').textContent, 'Social')
})

test('0gok: a hazard room hides the book threat when it matches the computed one', async () => {
  await open([creature], { room_type: 'hazard' })
  assert.match(screen.getByTestId('difficulty-badge').textContent, /^Low, party level 1/)
  assert.equal(screen.queryByTestId('printed-threat'), null)
})

test('fnr8: one unknown hazard is "the hazard"; a released encounter, which cannot be edited, is not told to pick', async () => {
  const one = { ...hazard(), monster: { ...hazard().monster, count: 1 } }
  await open([creature, one])
  fireEvent.click(screen.getByTestId('difficulty-badge'))
  assert.match(screen.getByTestId('threat-why').textContent, /Pick Simple or Complex on the hazard/)
  cleanup(); resetStore()
  await open([creature, one], { status: 'released' })
  fireEvent.click(screen.getByTestId('difficulty-badge'))
  assert.match(screen.getByTestId('threat-why').textContent, /1 hazard of unknown complexity/)
  assert.doesNotMatch(screen.getByTestId('threat-why').textContent, /Pick Simple/)
})
