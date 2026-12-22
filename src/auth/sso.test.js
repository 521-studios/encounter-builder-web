import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSso, SILENT_KEY, PARTIAL_SIGNOUT, SIGNED_OUT_KEY, takeSignedOut, createSessionCheck, keepSessionFresh } from './sso.js'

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

// xhiy: tabs share one stored user (localStorage) and one single-use refresh token.
const NOW = 1_000_000
const tabs = ({ expiresIn = 60, fail } = {}) => {
  const shared = { user: { expires_at: NOW + expiresIn, refresh_token: 'r0' }, requests: 0, used: new Set() }
  const tab = () => {
    const calls = []
    return {
      calls,
      getUser: async () => shared.user && { ...shared.user },
      removeUser: async () => {
        calls.push('remove')
        shared.user = null
      },
      signinSilent: async () => {
        shared.requests++
        const rt = shared.user.refresh_token
        await new Promise((r) => setTimeout(r, 5)) // the token round trip
        if (fail) throw fail
        if (shared.used.has(rt)) throw Object.assign(new Error('used'), { error: 'invalid_grant' })
        shared.used.add(rt)
        shared.user = { expires_at: NOW + 900, refresh_token: `r${shared.requests}` }
      },
    }
  }
  return { shared, tab }
}
const webLocks = () => {
  let tail = Promise.resolve()
  return { request: (_name, fn) => (tail = tail.then(fn, fn)) }
}
const now = () => NOW

test('two tabs checking together make one token request, and neither is signed out', async () => {
  const { shared, tab } = tabs()
  const locks = webLocks()
  const a = tab(), b = tab()
  await Promise.all([createSessionCheck({ manager: a, locks, now })(), createSessionCheck({ manager: b, locks, now })()])
  assert.equal(shared.requests, 1)
  assert.ok(shared.user)
  assert.deepEqual([...a.calls, ...b.calls], [])
})

test('without the lock the same two tabs race, and the loser signs out (why the lock is there)', async () => {
  const { shared, tab } = tabs()
  const a = tab(), b = tab()
  await Promise.all([createSessionCheck({ manager: a, now })(), createSessionCheck({ manager: b, now })()])
  assert.equal(shared.requests, 2)
  assert.equal(shared.user, null)
})

test('invalid_grant signs out; a network error or 5xx keeps the user', async () => {
  const ended = tabs({ fail: Object.assign(new Error('x'), { error: 'invalid_grant' }) })
  const t = ended.tab()
  await createSessionCheck({ manager: t, locks: webLocks(), now })()
  assert.deepEqual(t.calls, ['remove'])
  for (const fail of [new Error('Failed to fetch'), Object.assign(new Error('x'), { error: 'server_error' })]) {
    const down = tabs({ fail })
    const u = down.tab()
    await createSessionCheck({ manager: u, locks: webLocks(), now })()
    assert.deepEqual(u.calls, [])
    assert.ok(down.shared.user)
  }
})

test('a check within 30 s of another tab\'s refresh makes no request', async () => {
  const { shared, tab } = tabs({ expiresIn: 900 - 20 })
  await createSessionCheck({ manager: tab(), locks: webLocks(), now })()
  assert.equal(shared.requests, 0)
  const older = tabs({ expiresIn: 900 - 40 })
  await createSessionCheck({ manager: older.tab(), locks: webLocks(), now })()
  assert.equal(older.shared.requests, 1)
})

test('a user with no refresh token is left alone (no iframe sign-in on focus)', async () => {
  const { shared, tab } = tabs()
  shared.user.refresh_token = undefined
  await createSessionCheck({ manager: tab(), locks: webLocks(), now })()
  assert.equal(shared.requests, 0)
})

test('a check that finds the user gone shows signed out', async () => {
  const { shared, tab } = tabs()
  shared.user = null
  const t = tab()
  await createSessionCheck({ manager: t, locks: webLocks(), now })()
  assert.deepEqual(t.calls, ['remove'])
})

const target = () => {
  const l = {}
  return {
    l,
    addEventListener: (n, f) => (l[n] = f),
    removeEventListener: (n) => delete l[n],
    setTimeout: () => 1,
    clearTimeout: () => {},
  }
}
const keeper = ({ user = { expires_at: NOW + 600 } } = {}) => {
  const win = target(), doc = { ...target(), visibilityState: 'hidden' }
  doc.addEventListener = (n, f) => (doc.l[n] = f)
  const manager = { calls: [], getUser: async () => user, removeUser: async () => manager.calls.push('remove'), events: { addUserLoaded: () => {}, removeUserLoaded: () => {} } }
  let checks = 0
  const stop = keepSessionFresh({ manager, checkSession: async () => checks++, win, doc, userKey: 'oidc.user:A:eb', now })
  return { win, doc, manager, checks: () => checks, stop }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

test('the check runs on load with a stored user, and when the tab comes back into view', async () => {
  const k = keeper()
  await tick()
  assert.equal(k.checks(), 1)
  k.doc.l.visibilitychange()
  assert.equal(k.checks(), 1) // still hidden
  k.doc.visibilityState = 'visible'
  k.doc.l.visibilitychange()
  await tick()
  assert.equal(k.checks(), 2)
  const none = keeper({ user: null })
  await tick()
  assert.equal(none.checks(), 0) // no stored user: the once-per-tab prompt=none covers it
})

test('the user removed in another tab shows as signed out here at once', async () => {
  const k = keeper()
  k.win.l.storage({ key: 'other', newValue: null })
  k.win.l.storage({ key: 'oidc.user:A:eb', newValue: '{"expires_at":1}' })
  assert.deepEqual(k.manager.calls, [])
  k.win.l.storage({ key: 'oidc.user:A:eb', newValue: null })
  await tick()
  assert.deepEqual(k.manager.calls, ['remove'])
  k.stop()
  assert.equal(k.win.l.storage, undefined)
})
