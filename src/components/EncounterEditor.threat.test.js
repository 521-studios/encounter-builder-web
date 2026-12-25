import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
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
async function open(content) {
  const enc = { id: 'e1', name: 'Den', status: 'prepared', room_type: 'combat', party_level: 1, party_size: 4, printed_threat: 'low', content: [...content, { id: 'c', type: 'coin', coin: { gp: 20 } }], exits: [] }
  globalThis.fetch = async (url) => (String(url).endsWith('/encounters/e1') ? res(enc) : res(/\/(encounters|chapters)$/.test(String(url)) ? [] : {}))
  const { container } = render(<EncounterEditor campaignId="c1" encounterId="e1" onClose={() => {}} />)
  await screen.findByDisplayValue('Den')
  return container
}

test('3qik: a minimum threat shows in the badge and strip, with no treasure verdict, beside the book threat', async () => {
  const container = await open([creature, hazard()])
  const badge = screen.getByTestId('difficulty-badge')
  assert.equal(badge.textContent, 'Low or higher, party level 1')
  assert.match(badge.title, /60 XP \+ 2 hazards of unknown complexity/)
  assert.equal(screen.queryByTestId('treasure-flag'), null)
  assert.equal(screen.getByTestId('printed-threat').textContent, 'Book: Low') // "Low or higher" doesn't say the same
  document.documentElement.style.setProperty('--app-head-h', '107px')
  container.querySelector('.editor-header').getBoundingClientRect = () => ({ bottom: 0, top: -240 })
  act(() => { fireEvent.scroll(window) })
  assert.match(screen.getByTestId('editor-strip').textContent, /Low\+Low or higher/)
})

test('3qik: once the GM picks, the band is plain again', async () => {
  await open([creature, hazard('simple')])
  assert.equal(screen.getByTestId('difficulty-badge').textContent, 'Low, party level 1')
  assert.ok(screen.getByTestId('treasure-flag'))
  assert.equal(screen.queryByTestId('printed-threat'), null)
})

test('3qik: nothing but an unknown hazard is "Threat unknown", in the non-combat style', async () => {
  await open([hazard()])
  const badge = screen.getByTestId('difficulty-badge')
  assert.equal(badge.textContent, 'Threat unknown, party level 1')
  assert.match(badge.className, /difficulty-badge--noncombat/)
})
