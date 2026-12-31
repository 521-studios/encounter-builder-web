import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { UserManager } from 'oidc-client-ts'
import { config } from './config.js'
import { setAnon } from './api/anon.js'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

window.sessionStorage.setItem('eb.silentSignin', '1') // no silent try: there's no network here
const real = UserManager.prototype.signinRedirect
afterEach(() => { cleanup(); localStorage.clear(); UserManager.prototype.signinRedirect = real; window.history.replaceState({}, '', '/') })

// Answers where signing in would return to.
async function signIn() {
  let asked
  UserManager.prototype.signinRedirect = async (args) => { asked = args }
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  return asked.url_state
}

test('signing in returns to the page it was asked on', async () => {
  window.history.replaceState({}, '', '/?view=reports&report=r1')
  localStorage.setItem('eb:anon:active', '1') // the reports page needs a sign-in, whatever they used last
  render(<App />)
  assert.equal(await signIn(), '/?view=reports&report=r1')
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
    assert.deepEqual(asked.filter((u) => u.includes('/api/app')), [])
  } finally {
    globalThis.fetch = realFetch
  }
})

test('the Report a problem button: signed in only, and it leaves every email out of its picture', async () => {
  const seen = []
  const realFetch = globalThis.fetch
  const token = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`
  config.reports = true
  setAnon(false)
  globalThis.fetch = async (url) => {
    seen.push(String(url))
    const body = /report\/summary/.test(url) ? { unread: false } : /openid-configuration/.test(url) ? { issuer: config.authority, userinfo_endpoint: `${config.authority}/userinfo` } : /userinfo/.test(url) ? { email: 'gm@example.com' } : []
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
  } finally {
    config.reports = false
    globalThis.fetch = realFetch
  }
})
