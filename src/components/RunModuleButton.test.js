import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import RunModuleButton from './RunModuleButton.jsx'
import { store, registerContext, resetStore } from '../store/store.js'

// pmib.1: a module's title bar starts a run of it and opens the run.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  globalThis.fetch = realFetch
})
const mod = { id: 'module:m1', kind: 'module', name: 'Abomination Vaults', moduleId: 'm1' }

test('Run this module creates a run of it and hands back the run to open', async () => {
  let body
  globalThis.fetch = async (url, init) => {
    body = [String(url), init.method, JSON.parse(init.body)]
    return { ok: true, status: 201, text: async () => JSON.stringify({ id: 'r9', module_id: 'm1', name: 'Abomination Vaults' }) }
  }
  let opened
  render(<RunModuleButton module={mod} onStarted={(r) => (opened = r)} />)
  fireEvent.click(screen.getByTestId('run-module'))
  await waitFor(() => assert.ok(opened))
  assert.match(body[0], /\/api\/app\/runs$/)
  assert.equal(body[1], 'POST')
  assert.equal(body[2].module_id, 'm1')
  assert.deepEqual([opened.kind, opened.runId, opened.moduleName], ['run', 'r9', 'Abomination Vaults'])
})

test('a rename still waiting to save goes first, so the run gets the new name', async () => {
  registerContext('module:m1', { moduleId: 'm1' })
  const calls = []
  globalThis.fetch = async (url, init) => {
    calls.push(`${init.method} ${String(url).replace(/^.*\/api\/app/, '')}`)
    return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'r9', module_id: 'm1', name: 'Vault' }) }
  }
  store.module.edit('module:m1', { name: 'Vault', source: { name: 'New Book' } })
  let opened
  render(<RunModuleButton module={mod} onStarted={(r) => (opened = r)} />)
  fireEvent.click(screen.getByTestId('run-module'))
  await waitFor(() => assert.ok(opened))
  assert.deepEqual(calls, ['PUT /modules/m1', 'POST /runs'])
  assert.equal(opened.moduleName, 'Vault')
  assert.deepEqual(opened.moduleSource, { name: 'New Book' })
  assert.equal(store.module.pending('module:m1'), null) // saved, so nothing overrides the module
  resetStore()
})

test('a failed start says so beside the button and lets the GM try again', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '{"error":"could not create run"}' })
  render(<RunModuleButton module={mod} onStarted={() => assert.fail('opened')} />)
  fireEvent.click(screen.getByTestId('run-module'))
  assert.match((await screen.findByRole('alert')).textContent, /Couldn’t start a run/)
  assert.equal(screen.getByTestId('run-module').disabled, false)
})
