import { test, afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { UserManager } from 'oidc-client-ts'
import { config } from './config.js'
import { resetStore, saveAll, store, unsavedText } from './store/store.js'
import { stamp } from './revs.js'
import { resetPartyTreasure } from './partyTreasure.js'
import { setAnon, setReading } from './api/anon.js'
import { setCan } from './access.js'
import { APPS, token } from '../test/support/open-apps.mjs'

config.authority = 'https://auth.test'
const { default: App } = await import('./App.jsx')

// 04mpl.6: who Encounter Builder is open to. NONE: a list without it.
const NONE = ['lets-roll', 'rules-reference', 'account']
const USER = `oidc.user:${config.authority}:${config.clientId}`
const real = { fetch: globalThis.fetch, silent: UserManager.prototype.signinSilent, redirect: UserManager.prototype.signinRedirect }
let sent, renewals
beforeEach(() => {
  sent = []
  renewals = 0
  window.sessionStorage.setItem('eb.silentSignin', '1')
})
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  setAnon(false)
  setReading(false)
  setCan(() => true)
  localStorage.clear()
  window.sessionStorage.clear()
  globalThis.fetch = real.fetch
  UserManager.prototype.signinSilent = real.silent
  UserManager.prototype.signinRedirect = real.redirect
  window.history.replaceState({}, '', '/')
})
// everyone: the public list, or null when it can't be had. routes: { 'GET /x': body | (body) => [status, body] }
function at(search, { everyone = APPS, routes = {} } = {}) {
  globalThis.fetch = async (url, init = {}) => {
    const app = String(url).match(/\/api\/app(.*)$/), op = `${init.method || 'GET'} ${app?.[1]}`
    if (/apps\.json$/.test(url)) return everyone ? new Response(JSON.stringify({ apps: everyone })) : new Response('', { status: 503 })
    if (!app) return new Response('{}', { status: 404 })
    sent.push(op)
    const r = routes[op]
    const [status, body] = r === undefined ? [404, { error: 'no' }] : typeof r === 'function' ? r(init.body && JSON.parse(init.body)) : [200, r]
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  }
  window.history.replaceState({}, '', search)
  render(<App />)
}
// then: the apps in the token a renewal gives, or null for a renewal that fails.
function signedIn(apps, then = apps) {
  const now = () => Math.floor(Date.now() / 1000)
  const user = (list, iat, n) => ({ access_token: token({ apps: list, iat, n }), refresh_token: `r${n}`, token_type: 'Bearer', profile: { sub: 'gm' } }) // no expiry, so no timer outlives the test
  localStorage.setItem(USER, JSON.stringify(user(apps, now() - 300, 0)))
  UserManager.prototype.signinSilent = async function () {
    renewals++
    const list = typeof then === 'function' ? then() : then
    if (!list) throw new Error('offline')
    localStorage.setItem(USER, JSON.stringify(user(list, now(), renewals)))
    await this.events.load(await this.getUser())
  }
}
const heading = (name) => screen.findByRole('heading', { level: 1, name })
const CLOSED = 'Encounter Builder isn\'t open to your account yet'
const rows = () => [...document.querySelectorAll('.app-menu li a')].map((a) => a.textContent.replace(/[✓\u00a0]|\(.*\)/g, ''))
const room = { id: 'e1', name: 'Yard', rev: '1', status: 'prepared', content: [{ id: 'a', type: 'markdown', markdown: { title: 'Door', body: 'A plain door.' } }], monsters: [], treasure: [], currency: {}, exits: [] }
const mill = { id: 'm1', name: 'The Mill', access: 'owner', rev: '1' }
const MODULE = { 'GET /modules': [mill], 'GET /runs': [], 'GET /me': {}, 'GET /modules/m1': mill, 'GET /modules/m1/settings': {}, 'GET /modules/m1/chapters': [], 'GET /modules/m1/encounters': [room], 'GET /modules/m1/encounters/e1': room }

test('closed, signed out: every address says so, asks the API for nothing, and offers the work kept in this browser', async () => {
  for (const address of ['/', '/?module=m1&encounter=e1', '/?campaign=local']) {
    at(address, { everyone: NONE })
    await heading('Encounter Builder isn\'t open yet')
    assert.equal(window.location.pathname + window.location.search, address)
    assert.equal(screen.queryByText('Use without signing in'), null)
    assert.equal(screen.queryByRole('button', { name: 'Download your work' }), null)
    assert.deepEqual(rows(), ["Let's Roll", 'Encounter Builder', 'Rules Reference', 'Your account'])
    cleanup()
  }
  assert.deepEqual(sent, [])
})

test('closed, with work from the no-sign-in builder: it can be downloaded, and the builder doesn’t open', async () => {
  localStorage.setItem('eb:anon:active', '1')
  localStorage.setItem('eb:anon:v1', JSON.stringify({ encounters: { x: { id: 'x', name: 'My cave' } } }))
  at('/', { everyone: NONE })
  await heading('Encounter Builder isn\'t open yet')
  let blob
  const { createObjectURL, revokeObjectURL } = URL, { click } = window.HTMLAnchorElement.prototype
  URL.createObjectURL = (b) => ((blob = b), 'blob:x')
  URL.revokeObjectURL = () => {}
  window.HTMLAnchorElement.prototype.click = () => {}
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Download your work' }))
    assert.equal(JSON.parse(await blob.text()).encounters.x.name, 'My cave')
  } finally {
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    window.HTMLAnchorElement.prototype.click = click
  }
})

test('closed, signed in: renews once before saying so; another account asks for a sign-in', async () => {
  signedIn(NONE)
  let asked
  UserManager.prototype.signinRedirect = async (a) => { asked = a }
  at('/?module=m1')
  await heading(CLOSED)
  assert.equal(renewals, 1)
  assert.deepEqual(sent, [])
  assert.ok(screen.getByRole('button', { name: 'Sign out' }))
  fireEvent.click(screen.getByRole('button', { name: 'Use a different account' }))
  assert.deepEqual([asked.prompt, asked.url_state], ['login', '/?module=m1'])
})

test('opened since their token was made: they go straight in, to the address they came for', async () => {
  signedIn(NONE, APPS)
  at('/?module=m1&encounter=e1', { routes: MODULE })
  await screen.findByText('A plain door.')
  assert.equal(window.location.search, '?module=m1&encounter=e1')
})

test('not known is never closed: it says so, and Try again asks again', async () => {
  let apps = null
  signedIn(NONE, () => apps)
  at('/?module=m1&encounter=e1', { routes: MODULE })
  await heading(/Couldn't check whether Encounter Builder is open/)
  apps = APPS
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText('A plain door.')
  cleanup()

  localStorage.clear()
  at('/', { everyone: null })
  await heading(/Couldn't check whether/)
})

test('acting as someone who can’t see it: their closed page, with Stop, and no renewal', async () => {
  signedIn(APPS)
  window.sessionStorage.setItem('eb.impersonation', JSON.stringify({ ticket: 't', token: token({ sub: '2', apps: NONE }), exp: Date.now() + 9e5, sub: '2', act: 'gm' }))
  at('/')
  await heading(CLOSED)
  assert.ok(screen.getByTestId('impersonation-banner'))
  assert.ok(screen.getByRole('button', { name: 'Stop' }))
  assert.equal(screen.queryByRole('button', { name: 'Use a different account' }), null)
})

const offer = { module_name: 'The Mill', owner_name: 'Olive', name: 'Gus', access: 'read' }
const accept = async (answer, then) => {
  let apps = NONE
  signedIn(NONE, () => apps)
  at('/#join=SECRET', { routes: { ...MODULE, 'POST /invites/look': offer, 'POST /invites/accept': () => { if (answer[0] === 200) apps = then; return answer } } })
  fireEvent.click(await screen.findByRole('button', { name: 'Accept' }))
}

test('an invite lets them in: a new token first, then the module', async () => {
  await accept([200, { ...mill, access: 'read', owner_name: 'Olive' }], APPS)
  await screen.findByText('Yard')
  assert.equal(window.location.search, '?module=m1')
  assert.equal(window.sessionStorage.getItem('eb.join'), null)
})

test('let in, but the new token can’t be had: Try again, not "isn’t open"; then the module', async () => {
  await accept([200, { ...mill, access: 'read' }], null)
  await heading(/Couldn't check/)
  signedIn(NONE, APPS)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText('Yard')
})

test('an invite that can’t let them in: refused, failed, and no longer good', async () => {
  await accept([403, { error: 'invite_refused', error_description: 'x' }])
  await heading(/can't take new people by invite right now/)
  cleanup()
  await accept([503, { error: 'invite_failed', error_description: 'x' }])
  await heading(/Couldn't let you in just now/)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('button', { name: 'Accept' }) // the link is still good
  cleanup()
  signedIn(NONE)
  at('/#join=OLD')
  await heading(/This invite doesn't work any more/)
  assert.equal(window.sessionStorage.getItem('eb.join'), null)
})

test('closed while they work: a notice, their page stays, the text can be copied, and nothing is sent again by itself', async () => {
  signedIn(APPS)
  let puts = 0
  at('/?module=m1&encounter=e1', { routes: { ...MODULE, 'PUT /modules/m1/encounters/e1': () => (puts++, [403, { error: 'not_open', app: 'encounter-builder' }]) } })
  const name = await screen.findByRole('textbox', { name: /encounter name/i })
  fireEvent.change(name, { target: { value: 'The long yard' } })
  await screen.findByText(/has been closed for now, so your last change wasn't saved/, {}, { timeout: 3000 })
  assert.equal(screen.queryByTestId('save-error-banner'), null)
  assert.equal(name.value, 'The long yard')
  let copied
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { copied = t } }, configurable: true })
  fireEvent.click(screen.getByRole('button', { name: 'Copy unsaved text' }))
  await screen.findByText('Copied.')
  assert.match(copied, /name: The long yard/)
  assert.equal(screen.queryByText(/isn’t open to this account/), null) // the notice says it
  await act(() => saveAll()) // what a hidden tab does
  await act(() => store.encounters.flush('module:m1', 'e1')) // and leaving the room
  assert.equal(puts, 1)
  fireEvent.change(name, { target: { value: 'The longer yard' } }) // their own next change is
  await waitFor(() => assert.equal(puts, 2), { timeout: 3000 })
})

test('closed while they work on a chapter: the notice says it, and the chapter doesn’t say it again', async () => {
  signedIn(APPS)
  const chapter = { id: 'c1', name: 'One', order: 0, rev: '1' }
  at('/?module=m1&chapter=c1', { routes: { ...MODULE, 'GET /modules/m1/chapters': [chapter], 'PUT /modules/m1/chapters/c1': () => [403, { error: 'not_open', app: 'encounter-builder' }] } })
  const name = await screen.findByRole('textbox', { name: 'chapter name' })
  fireEvent.change(name, { target: { value: 'Two' } })
  await screen.findByText(/has been closed for now, so your last change wasn't saved/, {}, { timeout: 3000 })
  assert.equal(name.value, 'Two')
  assert.equal(screen.queryByText(/That wasn’t saved/), null)
  assert.equal(screen.queryByTestId('save-error-banner'), null)
})

test('closed to everyone, but perhaps not to whoever is signed in elsewhere: nothing is said until that’s known', async () => {
  window.sessionStorage.removeItem('eb.silentSignin')
  UserManager.prototype.signinRedirect = async () => {}
  let discovery
  at('/', { everyone: NONE })
  const answer = globalThis.fetch
  globalThis.fetch = (url, init) => /openid-configuration/.test(url) ? new Promise((done) => { discovery = () => done(new Response(JSON.stringify({ issuer: config.authority, end_session_endpoint: `${config.authority}/out`, authorization_endpoint: `${config.authority}/in` }), { headers: { 'Content-Type': 'application/json' } })) }) : answer(url, init)
  await new Promise((r) => setTimeout(r, 50))
  assert.equal(screen.queryByText(/isn't open yet/), null)
  discovery?.()
})

test('coming back to the tab renews the token: the invite’s page stays, until they’re let in', async () => {
  signedIn(NONE)
  at('/#join=OLD', { routes: MODULE })
  await heading(/This invite doesn't work any more/)
  const renewed = (apps) => act(async () => {
    signedIn(apps)
    await new UserManager({ authority: config.authority, client_id: config.clientId, redirect_uri: 'x' }).getUser()
    window.dispatchEvent(new window.Event('visibilitychange'))
    document.dispatchEvent(new window.Event('visibilitychange'))
    await new Promise((r) => setTimeout(r, 50))
  })
  await renewed(NONE)
  await heading(/This invite doesn't work any more/)
  await renewed(APPS)
  await screen.findByText('The Mill')
})

test('the text to copy has every change, numbers too, and nothing that was saved', () => {
  const quiet = { onSaved() {}, onError() {} }
  const was = Object.assign({ name: 'Yard', party_level: 3, content: [] })
  const line = { rec: { ...was, notes: 'Ogre' } }
  const BASE = Object.getOwnPropertySymbols(stamp({ rev: '1' }))[0]
  store.settings.edit('module:m1', { ...was, notes: 'Ogre', party_level: 19, title: 'Ogre' }, { ...quiet, from: { [BASE]: line } })
  assert.equal(unsavedText(), 'Yard\nparty level: 19\ntitle: Ogre')
})

test('Back twice, and the first answer comes last: the page is the one in the address (woq45)', async () => {
  signedIn(APPS)
  at('/?module=m1', { routes: { ...MODULE, 'GET /modules/m2': { id: 'm2', name: 'The Slow One', access: 'owner' }, 'GET /modules/m2/encounters': [], 'GET /modules/m2/chapters': [], 'GET /modules/m2/settings': {} } })
  await screen.findByText('The Mill')
  const answer = globalThis.fetch
  let release
  globalThis.fetch = async (url, init) => { if (/modules\/m2$/.test(url)) await new Promise((done) => (release = done)); return answer(url, init) }
  const go = (q) => { window.history.pushState({}, '', q); window.dispatchEvent(new window.PopStateEvent('popstate')) }
  go('/?module=m2')
  await waitFor(() => assert.ok(release))
  go('/?module=m1')
  await new Promise((r) => setTimeout(r, 30))
  await act(async () => { release(); await new Promise((r) => setTimeout(r, 30)) })
  assert.equal(window.location.search, '?module=m1')
  assert.ok(screen.getByText('The Mill'))
  assert.equal(screen.queryByText('The Slow One'), null)
})

test('signed out elsewhere while it’s closed to everyone: the closed page, not the sign-in screen', async () => {
  signedIn(APPS)
  at('/', { everyone: NONE, routes: MODULE })
  await screen.findByText('The Mill')
  localStorage.removeItem(USER)
  window.dispatchEvent(Object.assign(new window.Event('storage'), { key: USER, newValue: null }))
  await heading('Encounter Builder isn\'t open yet')
})

test('the line beside an invite, only while it isn’t open to everyone', async () => {
  window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  const routes = { ...MODULE, 'GET /modules/m1/sharing': { members: [], invites: [] } }
  for (const everyone of [NONE, APPS]) {
    signedIn(APPS)
    at('/?module=m1', { everyone, routes })
    fireEvent.click(await screen.findByTestId('share-module'))
    await screen.findByText('Make a link')
    await new Promise((r) => setTimeout(r, 30))
    assert.equal(Boolean(screen.queryByText(/isn’t open to everyone yet/)), everyone === NONE)
    cleanup()
    resetStore()
  }
})
