import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { config } from './config.js'
import { token, publicApps } from '../test/support/open-apps.mjs'
import { resetStore } from './store/store.js'
import { resetPartyTreasure } from './partyTreasure.js'
import { setAnon, setReading } from './api/anon.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

// r8kxw, signed out. The API answers the examples with no token, and 401 to anything else.
const USER = `oidc.user:${config.authority}:${config.clientId}`
const realFetch = globalThis.fetch
let calls
beforeEach(async () => {
  await publicApps()
  calls = []
  window.sessionStorage.setItem('eb.silentSignin', '1')
})
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  setAnon(false)
  setReading(false)
  localStorage.clear()
  window.sessionStorage.clear()
  globalThis.fetch = realFetch
  window.history.replaceState({}, '', '/')
})
const mill = { id: 'm1', name: 'The Mill', access: 'read', via: 'open', owner_name: 'Ann', open: { at: '2027-01-02T00:00:00Z', holder: 'Ann', licence: 'CC-BY-4.0', reserved: [], terms: '2026-12-31' } }
const OPEN = { 'GET /examples': [mill], 'GET /modules/m1': mill, 'GET /modules/m1/settings': {}, 'GET /modules/m1/chapters': [{ id: 'c1', name: 'One' }],
  'GET /modules/m1/encounters': [{ id: 'e1', name: 'Yard', content: [] }], 'GET /modules/m1/encounters/e1': { id: 'e1', name: 'Yard', content: [{ id: 'a', type: 'markdown', markdown: { title: 'Door', body: 'A plain door.' } }] } }
function at(search, routes = OPEN) {
  globalThis.fetch = async (url, init = {}) => {
    const app = String(url).match(/\/api\/app(.*)$/)
    const op = `${init.method || 'GET'} ${app ? app[1] : url}`
    const token = init.headers?.['X-Access-Token']
    if (app) calls.push([op, token])
    const r = routes[op]
    return new Response(JSON.stringify(r ?? { error: 'no' }), { status: r ? 200 : app && !token ? 401 : 404, headers: { 'Content-Type': 'application/json' } })
  }
  window.history.replaceState({}, '', search)
  render(React.createElement(App))
}
const signedIn = () => localStorage.setItem(USER, JSON.stringify({ access_token: token(), token_type: 'Bearer', profile: { sub: 'gm' } }))
const button = (name) => screen.findByRole('button', { name })

test('r8kxw: an example’s address opens to read while signed out, and asks for nothing that needs an account', async () => {
  at('/?module=m1&encounter=e1')
  await screen.findByText('A plain door.')
  assert.equal(window.location.search, '?module=m1&encounter=e1')
  await button('Sign in')
  await button('Make my own copy of The Mill')
  fireEvent.click(await button('About this module'))
  await screen.findByLabelText('edition')
  fireEvent.click(await button('The Mill'))
  await new Promise((r) => setTimeout(r, 50))
  assert.deepEqual(calls.filter(([op, token]) => token || !OPEN[op]), [])
})

test('r8kxw: the first screen lists the examples; one opens, and Examples goes back', async () => {
  at('/')
  await button('The Mill')
  assert.equal(document.activeElement, document.body) // arriving moves no focus
  fireEvent.click(await button('The Mill'))
  await button('Yard')
  assert.equal(window.location.search, '?module=m1')
  assert.equal(screen.queryByText('Use without signing in'), null)
  const examples = await button('Examples')
  assert.ok(examples.closest('.titlebar'))
  fireEvent.click(examples)
  await button('Use without signing in')
  await waitFor(() => assert.equal(window.location.search, ''))
  await waitFor(() => assert.equal(document.activeElement.textContent, 'Example adventures'))
  assert.equal(screen.queryByText('Your modules and runs'), null)
})

test('r8kxw: any other address still asks for a sign-in and keeps the link', async () => {
  at('/?module=private&encounter=e9')
  await button('Use without signing in')
  assert.equal(window.location.search, '?module=private&encounter=e9')
})

test('r8kxw: an API that answers nobody without a token leaves the sign-in screen as it was', async () => {
  at('/?module=m1', {})
  await button('Use without signing in')
  assert.equal(screen.queryByTestId('example-modules'), null)
  assert.equal(window.location.search, '?module=m1')
})

test('r8kxw: an expired sign-in reads as signed out, without its token', async () => {
  localStorage.setItem(USER, JSON.stringify({ access_token: token(), token_type: 'Bearer', expires_at: 1, profile: { sub: 'gm' } }))
  at('/?module=m1')
  await button('Yard')
  assert.deepEqual(calls.filter(([, token]) => token), [])
})

test('r8kxw: the copy they asked for is made once after signing in; not for someone who has one', async () => {
  const mine = { id: 'm2', name: 'The Mill', access: 'owner', copied_from: 'm1', created_at: '2027-01-03T00:00:00Z' }
  const routes = { ...OPEN, 'GET /modules': [], 'GET /runs': [], 'GET /me': {}, 'POST /modules/m1/copy': mine, 'GET /modules/m2/encounters': [], 'GET /modules/m2/chapters': [], 'GET /modules/m2/settings': {} }
  const copies = () => calls.filter(([op]) => op.startsWith('POST')).length
  signedIn()
  window.sessionStorage.setItem('eb.copy', 'm1')
  at('/?module=m1', routes)
  await waitFor(() => assert.equal(window.location.search, '?module=m2'))
  assert.equal(copies(), 1)
  assert.equal(window.sessionStorage.getItem('eb.copy'), null)
  window.history.back() // to the example: no second copy
  await button('Make my own copy of The Mill')
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(copies(), 1)

  cleanup()
  window.sessionStorage.setItem('eb.copy', 'm1')
  at('/?module=m1', { ...routes, 'GET /modules': [mine] })
  await button('Open my copy of The Mill')
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(copies(), 1)
})

test('r8kxw: Back gets past the quick builder’s and a private module’s addresses', async () => {
  at('/')
  await button('Use without signing in')
  window.history.replaceState({}, '', '/?start')
  window.history.pushState({}, '', '/?campaign=local&encounter=x')
  window.history.pushState({}, '', '/?module=private')
  window.history.pushState({}, '', '/')
  fireEvent.click(await button('The Mill'))
  await button('Yard')
  const before = window.history.length
  for (let i = 0; i < 4; i++) {
    window.history.back()
    await new Promise((r) => setTimeout(r, 60))
  }
  assert.equal(window.history.length, before)
  window.history.forward()
  await new Promise((r) => setTimeout(r, 60))
  window.history.go(3)
  await button('Yard') // the entries ahead are still there, so none was pushed on the way
})

test('r8kxw: the quick builder opened after an example lists its first encounter', async () => {
  at('/')
  fireEvent.click(await button('The Mill'))
  fireEvent.click(await button('Examples'))
  fireEvent.click(await button('Use without signing in'))
  await waitFor(() => assert.match(window.location.search, /campaign=local&encounter=/))
  await button('Untitled encounter')
})

test('r8kxw: a copy asked for isn’t made later, after going elsewhere', async () => {
  const routes = { ...OPEN, 'GET /runs': [], 'GET /me': {}, 'POST /modules/m1/copy': { id: 'm2', name: 'x' } } // the list of modules fails
  signedIn()
  window.sessionStorage.setItem('eb.copy', 'm1')
  at('/?module=m1', routes)
  await button('Make my own copy of The Mill')
  routes['GET /modules'] = []
  fireEvent.click(await button(/switch module or run/))
  fireEvent.click(await button('All modules and runs'))
  fireEvent.click(await button('The Mill'))
  await button('Make my own copy of The Mill')
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(calls.filter(([op]) => op.startsWith('POST')), [])
})
