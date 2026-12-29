import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup } from '@testing-library/react'
import RuleDialog from './RuleDialog.jsx'
import { setTokenProvider } from '../api/token.js'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

// hvag7: each kind of link draws its own card, and a link with an entry id skips the lookup.
test('a condition, a skill and a spell each open on their own card, straight from an entry id', async () => {
  window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
  setTokenProvider(async () => 't')
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(url.replace(/.*\/entries\//, ''))
    const body = { name: 'It', text: 'x', skill: {}, spell: {} }
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body), json: async () => body }
  }
  for (const [kind, card] of [['Conditions', 'condition-card'], ['Skills', 'skill-card'], ['Spells', 'spell-card']]) {
    render(<RuleDialog link={{ 'game-obj': kind, aonid: 1, name: 'it', entry_id: `e-${kind}` }} onClose={() => {}} />)
    assert.ok(await screen.findByTestId(card))
    cleanup()
  }
  assert.deepEqual(asked, ['e-Conditions/full', 'e-Skills/full', 'e-Spells/full'])
})
