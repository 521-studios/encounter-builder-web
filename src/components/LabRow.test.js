import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import MonsterLine from './MonsterLine.jsx'
import { setTokenProvider } from '../api/token.js'
import { anyHeld } from '../store/store.js'

const entry = { ...JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url))), name: 'Boggard Hunter', 'game-id': 'hunter', schema_version: 1.4 }
const realFetch = globalThis.fetch
let replayed
beforeEach(() => {
  setTokenProvider(async () => 't')
  replayed = []
  globalThis.fetch = async (url, opts = {}) => {
    let body = { results: [], total: 0 }
    if (String(url).includes('/entries/hunter')) body = entry
    if (String(url).includes('/api/ml/replay')) {
      const rec = JSON.parse(opts.body)
      replayed.push(rec)
      const json = { ...entry, name: rec.name }
      const named = rec.name === entry.name ? [] : [{ kind: 'set', params: { target: '/name', value: rec.name } }] // as the server says it
      const ref = { base: rec.base, modifications: [...rec.steps.map(({ on, ...s }) => s), ...named] } // eslint-disable-line no-unused-vars
      body = { replay: 'done', json, ref, level: 1 }
    }
    const text = JSON.stringify(body)
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => text, json: async () => body }
  }
})
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

const plain = { ref: { game_id: 'hunter' }, count: 1, loadout: [] }
const line = (props) => <MonsterLine monster={plain} itemId="a" entryOf={() => entry} onChange={() => {}} onRemove={() => {}} {...props} />
const show = () => fireEvent.click(screen.getByRole('button', { name: /^show stat block/ }))

test('a run only shows the creature; a table row keeps the template picker', async () => {
  render(line({ onUpdate: async () => {}, blockReadOnly: true }))
  show()
  await screen.findByText(/^Perception/)
  assert.equal(screen.queryByRole('button', { name: 'Edit creature' }), null)
  assert.equal(screen.queryByLabelText('pronouns'), null)
  cleanup()
  render(line({}))
  show()
  await screen.findByLabelText('pronouns')
  assert.equal(screen.queryByRole('button', { name: 'Edit creature' }), null)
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
