import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import MonsterLine from './MonsterLine.jsx'
import HazardLine from './HazardLine.jsx'
import AfflictionLine from './AfflictionLine.jsx'
import { setTokenProvider } from '../api/token.js'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

// quck.5.4: with the game_id alone, a creature that shares it with a spell loaded as the spell.
for (const [prop, Line] of Object.entries({ monster: MonsterLine, hazard: HazardLine, affliction: AfflictionLine })) {
  test(`a ${prop} picked in the search is stored with its entry id and its game_id`, async () => {
    const row = { entry_id: 'e1', game_id: 'shared', name: 'Unseen Servant', type: 'monsters', level: -1, edition: 'legacy' }
    setTokenProvider(async () => 't')
    globalThis.fetch = async () => new Response(JSON.stringify([row]), { headers: { 'content-type': 'application/json' } })
    const changes = []
    render(<Line {...{ [prop]: { ref: { game_id: '' }, count: 1 } }} entryOf={() => null} onChange={(x) => changes.push(x)} onRemove={() => {}} />)
    fireEvent.change(screen.getByTestId('creature-search'), { target: { value: 'unseen' } })
    fireEvent.click(await screen.findByTestId('search-result'))
    assert.deepEqual(changes.at(-1).ref, { entry_id: 'e1', game_id: 'shared' })
  })
}
