import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import RunLink from './RunLink.jsx'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

const run = { runId: 'r1', moduleName: 'Vaults', letsRollGameId: '' }
const answer = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body) })

// 6gju.14: the games come from EB's own API, which asks membership-service.
test('the picker lists the games you GM, and picking one links the game and its party', async () => {
  const calls = []
  globalThis.fetch = async (url, opts) => {
    calls.push([opts.method, String(url), opts.body && JSON.parse(opts.body)])
    if (opts.method === 'PUT') return answer(200, { id: 'r1', name: 'Run', module_id: 'm1', lets_roll_game_id: '3', party_id: '3' })
    return answer(200, [{ id: '3', name: 'Vaults', am_gm: true }, { id: '4', name: 'I only play', am_gm: false }])
  }
  let changed
  render(<RunLink run={run} onChange={(c) => (changed = c)} />)
  await screen.findByRole('option', { name: 'Vaults' })
  assert.equal(screen.queryByRole('option', { name: 'I only play' }), null)
  fireEvent.change(screen.getByLabelText('Let’s Roll game'), { target: { value: '3' } })
  await waitFor(() => assert.equal(changed?.letsRollGameId, '3'))
  assert.match(calls[0][1], /\/api\/app\/games$/)
  assert.deepEqual(calls[1][2], { lets_roll_game_id: '3', party_id: '3' })
})

test('when the list fails, it says so', async () => {
  globalThis.fetch = async () => answer(502, { error: "the game list isn't answering" })
  render(<RunLink run={run} onChange={() => {}} />)
  assert.equal((await screen.findByRole('alert')).textContent, "Could not load your Let’s Roll games: the game list isn't answering")
})
