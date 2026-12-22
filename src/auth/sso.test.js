import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSso, SILENT_KEY, PARTIAL_SIGNOUT, SIGNED_OUT_KEY, takeSignedOut } from './sso.js'

const storage = () => {
  const m = new Map()
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }
}
const fakeManager = ({ endSession = 'https://auth/end_session', user = { id_token: 'idt' }, callback } = {}) => {
  const calls = []
  const handlers = []
  return {
    calls,
    handlers,
    metadataService: { getEndSessionEndpoint: async () => endSession },
    signinRedirect: async (a) => calls.push(['signin', a]),
    signinRedirectCallback: callback || (async () => ({ url_state: '/?encounter=e1' })),
    signoutRedirect: async (a) => calls.push(['signout', a]),
    removeUser: async () => calls.push(['remove']),
    getUser: async () => user,
    settings: { client_id: 'eb-web' },
    events: { addSilentRenewError: (h) => handlers.push(h), removeSilentRenewError: () => {} },
  }
}
const loc = () => ({ pathname: '/', search: '?module=m1', origin: 'https://eb', assigned: [], assign(u) { this.assigned.push(u) } })

test('trySilent redirects with prompt=none once per tab, carrying the current path', async () => {
  const manager = fakeManager(), s = storage()
  const sso = createSso({ manager, storage: s, location: loc() })
  assert.equal(await sso.trySilent(), true)
  assert.deepEqual(manager.calls, [['signin', { prompt: 'none', url_state: '/?module=m1' }]])
  assert.equal(await sso.trySilent(), false) // the tab already tried: no loop
  assert.equal(manager.calls.length, 1)
})

test('trySilent does nothing where the provider has no end_session (lets-roll, pre-cut-over)', async () => {
  const manager = fakeManager({ endSession: null })
  assert.equal(await createSso({ manager, storage: storage(), location: loc() }).trySilent(), false)
  assert.deepEqual(manager.calls, [])
})

test('trySilent does nothing without sessionStorage (no loop guard)', async () => {
  const manager = fakeManager()
  const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
  assert.equal(await createSso({ manager, storage: broken, location: loc() }).trySilent(), false)
  assert.deepEqual(manager.calls, [])
})

test('completeLogin lands on the carried path; no session is not an error', async () => {
  assert.equal(await createSso({ manager: fakeManager(), storage: storage(), location: loc() }).completeLogin(), '/?encounter=e1')
  const none = fakeManager({ callback: async () => { throw Object.assign(new Error('login_required'), { error: 'login_required', url_state: '/?module=m1' }) } })
  assert.equal(await createSso({ manager: none, storage: storage(), location: loc() }).completeLogin(), '/?module=m1')
  const bad = fakeManager({ callback: async () => { throw Object.assign(new Error('nope'), { error: 'access_denied' }) } })
  await assert.rejects(createSso({ manager: bad, storage: storage(), location: loc() }).completeLogin(), /nope/)
  const offsite = fakeManager({ callback: async () => ({ url_state: '//evil.example/x' }) })
  assert.equal(await createSso({ manager: offsite, storage: storage(), location: loc() }).completeLogin(), '/')
})

test('logout ends the session everywhere with the id_token hint, and stops the next silent try', async () => {
  const manager = fakeManager(), s = storage()
  await createSso({ manager, storage: s, location: loc() }).logout()
  assert.deepEqual(manager.calls, [['signout', { id_token_hint: 'idt', post_logout_redirect_uri: 'https://eb/', extraQueryParams: { client_id: 'eb-web' } }]])
  assert.equal(s.getItem(SILENT_KEY), '1')
})

test('logout is local where the provider has no end_session', async () => {
  const manager = fakeManager({ endSession: null }), l = loc()
  await createSso({ manager, storage: storage(), location: l }).logout()
  assert.deepEqual(manager.calls, [['remove']])
  assert.deepEqual(l.assigned, ['/'])
})

test('a refresh refused with invalid_grant signs the GM out; other renew errors do not', async () => {
  const manager = fakeManager()
  createSso({ manager, storage: storage(), location: loc() }).watchRefresh()
  manager.handlers[0]({ error: 'temporarily_unavailable' })
  assert.deepEqual(manager.calls, [])
  manager.handlers[0]({ error: 'invalid_grant' })
  assert.deepEqual(manager.calls, [['remove']])
})

test('logout that cannot reach the provider signs out here and says the other apps are not', async () => {
  const unreachable = fakeManager()
  unreachable.metadataService.getEndSessionEndpoint = async () => { throw new Error('network') }
  await assert.rejects(createSso({ manager: unreachable, storage: storage(), location: loc() }).logout(), { message: PARTIAL_SIGNOUT })
  assert.deepEqual(unreachable.calls, [['remove']])
  const refused = fakeManager()
  refused.signoutRedirect = async () => { throw new Error('navigate failed') }
  await assert.rejects(createSso({ manager: refused, storage: storage(), location: loc() }).logout(), { message: PARTIAL_SIGNOUT })
  assert.deepEqual(refused.calls, [['remove']])
})

test('trySilent stays signed out when discovery fails', async () => {
  const manager = fakeManager()
  manager.metadataService.getEndSessionEndpoint = async () => { throw new Error('network') }
  assert.equal(await createSso({ manager, storage: storage(), location: loc() }).trySilent(), false)
  assert.deepEqual(manager.calls, [])
})

test('an invalid_grant whose removeUser fails does not throw out of the event handler', async () => {
  const manager = fakeManager()
  manager.removeUser = async () => { throw new Error('storage') }
  createSso({ manager, storage: storage(), location: loc() }).watchRefresh()
  manager.handlers[0]({ error: 'invalid_grant' })
  await new Promise((r) => setTimeout(r, 0)) // an unhandled rejection would fail the run
})

test('the signed-out-everywhere note shows once after an end_session sign-out, never after a local or failed one', async () => {
  const s = storage()
  await createSso({ manager: fakeManager(), storage: s, location: loc() }).logout()
  assert.equal(takeSignedOut(s), true)
  assert.equal(takeSignedOut(s), false) // once
  const local = storage()
  await createSso({ manager: fakeManager({ endSession: null }), storage: local, location: loc() }).logout()
  assert.equal(takeSignedOut(local), false)
  const failed = storage(), refused = fakeManager()
  refused.signoutRedirect = async () => { throw new Error('x') }
  await assert.rejects(createSso({ manager: refused, storage: failed, location: loc() }).logout())
  assert.equal(failed.getItem(SIGNED_OUT_KEY), null)
  assert.equal(takeSignedOut(storage()), false) // a cold visit
})
