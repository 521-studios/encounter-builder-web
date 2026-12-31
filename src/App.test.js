import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { UserManager } from 'oidc-client-ts'
import { config } from './config.js'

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
    assert.deepEqual(asked.filter((u) => u.includes('/api/app')), [])
  } finally {
    globalThis.fetch = realFetch
  }
})
