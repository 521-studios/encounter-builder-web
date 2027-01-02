import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { UserManager } from 'oidc-client-ts'
import { config } from './config.js'
import { token, publicApps } from '../test/support/open-apps.mjs'
import { setAnon } from './api/anon.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

window.sessionStorage.setItem('eb.silentSignin', '1') // no silent try: there's no network here
const real = UserManager.prototype.signinRedirect
beforeEach(() => publicApps())
afterEach(() => { cleanup(); localStorage.clear(); UserManager.prototype.signinRedirect = real; window.history.replaceState({}, '', '/') })

// Answers where signing in would return to.
async function signIn() {
  let asked
  UserManager.prototype.signinRedirect = async (args) => { asked = args }
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  return asked.url_state
}

test('signing in returns to the page it was asked on', async () => {
  localStorage.setItem('eb:anon:active', '1') // these pages need a sign-in, whatever they used last
  for (const page of ['/?view=reports&report=r1', '/?module=m1&encounter=e1', '/?run=r1', '/?campaign=57']) {
    window.history.replaceState({}, '', page)
    render(<App />)
    assert.equal(await signIn(), page)
    cleanup()
  }
})

test('the no-sign-in builder opens again at its own addresses', async () => {
  for (const page of ['/', '/?campaign=local']) {
    localStorage.setItem('eb:anon:active', '1')
    window.history.replaceState({}, '', page)
    render(<App />)
    assert.ok(await screen.findByRole('button', { name: 'Exit' }), page)
    cleanup()
  }
})

test('the no-sign-in builder: Exit then Sign in starts afresh, and it has no reports page', async () => {
  const enter = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Use without signing in' }))
    await waitFor(() => assert.match(window.location.search, /campaign=local/))
  }
  render(<App />)
  await enter()
  fireEvent.click(screen.getByRole('button', { name: 'Exit' }))
  assert.equal(await signIn(), '/')

  await enter()
  window.history.replaceState({}, '', '/?view=reports')
  fireEvent.popState(window)
  await waitFor(() => assert.equal(window.location.search, '?campaign=local'))
  assert.equal(screen.queryByText('Problem reports'), null)
})

// aruo3
test('the no-sign-in builder never shows the signed-in list, and leaves Back no address to bounce off', async () => {
  const asked = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => { asked.push(String(url)); throw new Error('offline') }
  try {
    render(<App />)
    const before = window.history.length
    fireEvent.click(await screen.findByRole('button', { name: 'Use without signing in' }))
    await waitFor(() => assert.match(window.location.search, /campaign=local&encounter=/))
    assert.equal(window.history.length, before, 'it took the place of the sign-in page')

    for (const address of ['/', '/?module=theirs']) {
      window.history.replaceState({}, '', address)
      fireEvent.popState(window)
      await waitFor(() => assert.equal(window.location.search, '?campaign=local'))
      assert.ok(await screen.findByTestId('empty-main'))
      assert.equal(screen.queryByText('Your modules and runs'), null)
    }
    assert.equal(window.history.length, before)
    assert.deepEqual(asked.filter((u) => u.includes('/api/app')), ['/api/app/examples']) // the first screen's (r8kxw); the builder asks for nothing
  } finally {
    globalThis.fetch = realFetch
  }
})

test('the Report a problem button: signed in only, and it leaves every email out of its picture', async () => {
  const seen = []
  const sent = []
  const realFetch = globalThis.fetch
  const theirs = token({ sub: '2' })
  config.reports = true
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true } // jsdom has none
  window.HTMLDialogElement.prototype.close = function () { this.open = false }
  setAnon(false)
  globalThis.fetch = async (url, init = {}) => {
    seen.push(String(url))
    if (/report\/reports$/.test(url)) sent.push(JSON.parse(init.body))
    const target = JSON.stringify(init.headers ?? {}).includes(theirs)
    const body = /\/runs\/5$/.test(url) ? { id: 5, module_id: 3, name: 'Run', lets_roll_game_id: 77 } : /report\/summary/.test(url) ? { unread: false } : /openid-configuration/.test(url) ? { issuer: config.authority, userinfo_endpoint: `${config.authority}/userinfo` } : /userinfo/.test(url) ? { email: target ? 'player@example.com' : 'gm@example.com' } : []
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
  }
  try {
    render(<App />)
    await screen.findByRole('button', { name: 'Sign in' })
    assert.equal(screen.queryByRole('button', { name: 'Report a problem' }), null)
    cleanup()

    window.localStorage.setItem(`oidc.user:${config.authority}:${config.clientId}`, JSON.stringify({ access_token: token({ sub: '1' }), token_type: 'Bearer', profile: { sub: '1' } })) // no expiry, so no timer outlives the test
    render(<App />)
    await screen.findByRole('button', { name: 'Report a problem' })
    await waitFor(() => assert.ok(seen.includes('/api/report/summary')))
    assert.ok((await screen.findByText('gm@example.com')).closest('[data-report-hide]'))
    cleanup()

    window.sessionStorage.setItem('eb.impersonation', JSON.stringify({ ticket: 't', token: theirs, exp: Date.now() + 9e5, sub: '2', act: '1' }))
    window.history.replaceState({}, '', '/?run=5&encounter=9')
    render(<App />)
    assert.ok((await screen.findByText('player@example.com')).closest('[data-report-hide]'))
    await waitFor(() => assert.match(document.querySelector('.titlebar').textContent, /Run/))
    fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }))
    fireEvent.change(await screen.findByRole('textbox', { name: /What went wrong/ }), { target: { value: 'It broke' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Send/ }))
    await waitFor(() => assert.equal(sent.length, 1))
    assert.equal(String(sent[0].game_id), '77')
    assert.equal(String(sent[0].encounter_id), '9')
  } finally {
    window.sessionStorage.clear()
    config.reports = false
    globalThis.fetch = realFetch
  }
})

test('34y24: a sign-in refused while the app is starting ends signed out', async () => {
  const realFetch = globalThis.fetch, { signinSilent } = UserManager.prototype
  const key = `oidc.user:${config.authority}:${config.clientId}`
  window.sessionStorage.setItem('eb.renewed', String(Date.now())) // asked auth-service just now: no redirect
  let answer
  globalThis.fetch = (url) => /apps\.json$/.test(url) ? Promise.resolve(new Response('', { status: 503 })) : new Promise((resolve) => { answer = () => resolve(new Response('{}', { status: 404 })) }) // the run's own lookup, still on its way
  UserManager.prototype.signinSilent = async () => { throw Object.assign(new Error('used'), { error: 'invalid_grant' }) }
  try {
    localStorage.setItem(key, JSON.stringify({ access_token: token(), refresh_token: 'r', token_type: 'Bearer', profile: { sub: 'gm' }, expires_at: Math.floor(Date.now() / 1000) + 600 }))
    window.history.replaceState({}, '', '/?run=r1')
    render(<App />)
    await waitFor(() => assert.ok(answer))
    document.dispatchEvent(new window.Event('visibilitychange')) // the check
    await waitFor(() => assert.equal(localStorage.getItem(key), null))
    answer()
    assert.ok(await screen.findByRole('button', { name: 'Sign in' }))
    assert.equal(screen.queryByRole('button', { name: 'Sign out' }), null)
  } finally {
    globalThis.fetch = realFetch
    UserManager.prototype.signinSilent = signinSilent
    window.sessionStorage.removeItem('eb.renewed')
  }
})

test('r0j20: a room opens at its top, and closing it goes back to where the list was', async () => {
  const realFetch = globalThis.fetch, { scrollTo } = window
  const key = `oidc.user:${config.authority}:${config.clientId}`
  const room = (id) => ({ id, name: `Room ${id}`, status: 'prepared', content: [], monsters: [], treasure: [], currency: {}, exits: [] })
  const answers = [[/\/modules\/m1$/, { id: 'm1', name: 'Mine' }], [/\/modules\/m2$/, { id: 'm2', name: 'Other' }], [/chapters$/, []], [/encounters$/, [room('a'), room('b')]], [/encounters\/a$/, room('a')], [/encounters\/b$/, room('b')]]
  globalThis.fetch = async (url) => new Response(JSON.stringify(answers.find(([re]) => re.test(url))?.[1] ?? {}), { headers: { 'Content-Type': 'application/json' } })
  let y = 0
  window.scrollTo = (_x, to) => { y = to }
  Object.defineProperty(window, 'scrollY', { get: () => y, configurable: true })
  try {
    localStorage.setItem(key, JSON.stringify({ access_token: token(), token_type: 'Bearer', profile: { sub: 'gm' } }))
    window.history.replaceState({}, '', '/?module=m1')
    render(<App />)
    const a = await screen.findByRole('button', { name: 'Room a' })
    y = 700
    fireEvent.click(a)
    await screen.findByLabelText('encounter name')
    assert.equal(y, 0, 'opened')
    y = 300
    document.querySelector('.main').scrollTop = 300 // where a wide screen scrolls
    fireEvent.click(screen.getByRole('button', { name: 'Room b' }))
    assert.deepEqual([y, document.querySelector('.main').scrollTop], [0, 0], 'the next room')
    fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
    assert.equal(y, 700, 'back to the list')
    fireEvent.click(await screen.findByRole('button', { name: 'Room a' }))
    await screen.findByLabelText('encounter name')
    window.history.pushState({}, '', '/?module=m2')
    fireEvent.popState(window)
    await waitFor(() => assert.ok(!screen.queryByLabelText('encounter name') && screen.getByText('Other')))
    assert.equal(y, 0, "another module's list")
  } finally {
    globalThis.fetch = realFetch
    window.scrollTo = scrollTo
    delete window.scrollY
    window.history.replaceState({}, '', '/')
  }
})
