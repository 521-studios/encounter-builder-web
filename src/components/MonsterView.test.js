import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, waitFor, fireEvent } from '@testing-library/react'
import MonsterView from './MonsterView.jsx'
import { setTokenProvider } from '../api/token.js'
import { readFileSync } from 'node:fs'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})

// h1hn.35: a Monster Lab creature based on a published one carries the Lab's Mods
// ({kind, …}), which EB can't re-apply. It's drawn from its json: no template apply,
// and no EB template or override controls that would rewrite the Lab's ref.
test('a Monster Lab creature based on a published one draws from its json, with no template apply', async () => {
  setTokenProvider(async () => 't')
  const calls = []
  globalThis.fetch = async (url, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${url}`)
    return { ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"results":[],"total":0}', json: async () => ({ results: [], total: 0 }) }
  }
  // A real creature (pfsrd2 Boggard Hunter, renamed as a Lab creature would be).
  const json = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const monster = {
    ref: {
      base: { game_id: 'hunter' },
      modifications: [{ kind: 'template', id: '01LAB', v: 1, params: { game_id: 'elite', name: 'Elite' } }, { kind: 'bonus', id: '01B', v: 1, params: {} }],
      json,
    },
    count: 1,
    loadout: [],
  }
  const changes = []
  const { container } = render(<MonsterView monster={monster} onChange={(m) => changes.push(m)} />)
  await waitFor(() => assert.match(container.textContent, /Altered Hunter/))
  assert.equal(container.textContent.includes('Could not load stat block'), false)
  assert.deepEqual(calls.filter((c) => c.startsWith('POST') || c.includes('/entries/hunter')), [], 'no base fetch, no template apply')
  assert.equal(screen.queryByTestId('template-select'), null, "EB's template picker would drop the Lab's Mods")
  assert.equal(screen.getByTestId('lab-templates-note').textContent, 'Templates for this creature are added in Monster Lab')
  assert.deepEqual(changes, [], "the Lab's ref is never rewritten")
})

// h1hn.36: identity overrides on a Lab creature, with no stat tweaks; the write keeps the Lab's Mods and json.
test('a Monster Lab creature takes identity overrides, kept after its Mods', async () => {
  setTokenProvider(async () => 't')
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"results":[],"total":0}', json: async () => ({ results: [], total: 0 }) })
  const json = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const mods = [{ kind: 'bonus', id: '01B', v: 1, params: {} }]
  const monster = { ref: { base: { game_id: 'hunter' }, modifications: [...mods, { instance_overrides: { pronouns: 'he/him' } }], json }, count: 1, loadout: [] }
  const changes = []
  render(<MonsterView monster={monster} onChange={(m) => changes.push(m)} />)
  const alignment = await screen.findByLabelText('alignment')
  assert.equal(screen.getByLabelText('pronouns').value, 'he/him', 'stored overrides load')
  assert.equal(screen.queryByText('+ tweak'), null, 'no stat tweaks on a Lab row')
  fireEvent.change(alignment, { target: { value: 'CE' } })
  const ref = changes.at(-1).ref
  assert.deepEqual(ref.modifications, [...mods, { instance_overrides: { pronouns: 'he/him', alignment: 'CE', initiative: '' } }])
  assert.equal(ref.json, json, "the Lab's block is kept")
  assert.deepEqual(ref.base, { game_id: 'hunter' })
})

// kdv8: the library draws "→ Remastered" as a button when it has a handler. EB has
// nowhere to take it, so it passes none and the block (and its print) leaves it out.
test('the stat block offers no link to the other edition', async () => {
  setTokenProvider(async () => 't')
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), text: async () => '{"results":[],"total":0}', json: async () => ({ results: [], total: 0 }) })
  const fixture = JSON.parse(readFileSync(new URL('../../test/fixtures/boggard-hunter-lab.json', import.meta.url)))
  const json = { ...fixture, edition: 'legacy', alternate_link: { type: 'alternate_link', 'game-obj': 'Monsters', aonid: 3204, alternate_type: 'remastered' } }
  const { container } = render(<MonsterView monster={{ ref: { json }, count: 1, loadout: [] }} onChange={() => {}} />)
  await waitFor(() => assert.match(container.textContent, /\(Legacy\)/))
  assert.doesNotMatch(container.textContent, /→ Remastered/)
})
