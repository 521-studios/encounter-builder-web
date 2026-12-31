import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSso, SILENT_KEY, RENEWED_KEY, PARTIAL_SIGNOUT, SIGNED_OUT_KEY, takeSignedOut, createSessionCheck, keepSessionFresh, expiredHandler, loadUser } from './sso.js'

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
      events: { load: (u) => calls.push(['load', u.expires_at]) },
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
const quiet = (fn) => async () => {
  const { info, warn } = console
  console.info = console.warn = () => {}
  try {
    await fn()
  } finally {
    Object.assign(console, { info, warn })
  }
}

test('two tabs checking together make one token request, and neither is signed out', async () => {
  const { shared, tab } = tabs()
  const locks = webLocks()
  const a = tab(), b = tab()
  await Promise.all([createSessionCheck({ manager: a, locks, now })(), createSessionCheck({ manager: b, locks, now })()])
  assert.equal(shared.requests, 1)
  assert.ok(shared.user)
  assert.ok(![...a.calls, ...b.calls].includes('remove'))
  // the tab that waited took the other's tokens onto its own expiry timer
  assert.deepEqual([...a.calls, ...b.calls], [['load', NOW + 900]])
})

test('without the lock the same two tabs race: the loser is refused, and takes the tokens the winner stored', quiet(async () => {
  const { shared, tab } = tabs()
  const a = tab(), b = tab()
  await Promise.all([createSessionCheck({ manager: a, now })(), createSessionCheck({ manager: b, now })()])
  assert.equal(shared.requests, 2)
  assert.deepEqual([...a.calls, ...b.calls], [['load', NOW + 900]])
  assert.ok(shared.user)
}))

test('invalid_grant signs out; a network error or 5xx keeps the user and rejects', quiet(async () => {
  const ended = tabs({ fail: Object.assign(new Error('x'), { error: 'invalid_grant' }) })
  const t = ended.tab()
  await createSessionCheck({ manager: t, locks: webLocks(), now })()
  assert.deepEqual(t.calls, ['remove'])
  for (const fail of [new Error('Failed to fetch'), Object.assign(new Error('x'), { error: 'server_error' })]) {
    const down = tabs({ fail })
    const u = down.tab()
    await assert.rejects(createSessionCheck({ manager: u, locks: webLocks(), now })())
    assert.deepEqual(u.calls, [])
    assert.ok(down.shared.user)
  }
}))

// 34y24: a page left while it refreshes loses the new refresh token, and the used one is refused.
const refused = Object.assign(new Error('x'), { error: 'invalid_grant' })
test('a refused refresh asks renew first, and keeps the user if that takes over', quiet(async () => {
  for (const [renews, calls] of [[true, []], [false, ['remove']]]) {
    const { tab, shared } = tabs({ fail: refused })
    const t = tab(), asked = []
    await createSessionCheck({ manager: t, locks: webLocks(), now, renew: async (u) => { asked.push(u.refresh_token); return renews } })()
    assert.deepEqual([asked, t.calls, Boolean(shared.user)], [['r0'], calls, renews])
  }
  const down = tabs({ fail: refused })
  const t = down.tab()
  await assert.rejects(createSessionCheck({ manager: t, locks: webLocks(), now, renew: async () => { throw new Error('offline') } })())
  assert.ok(down.shared.user) // auth-service can't be asked: kept, and tried again
}))

test('a refusal is dropped when the user signed out or in anew meanwhile; a paused check asks nothing', async () => {
  for (const [user, calls] of [[null, []], [{ expires_at: NOW + 900, refresh_token: 'new' }, [['load', NOW + 900]]]]) {
    const { tab, shared } = tabs({ fail: refused })
    const t = tab()
    const checking = createSessionCheck({ manager: t, locks: webLocks(), now, renew: async () => assert.fail('renewed') })()
    await new Promise((done) => setTimeout(done, 1))
    shared.user = user
    await checking
    assert.deepEqual([t.calls, shared.user], [calls, user])
  }
  const { tab, shared } = tabs()
  await createSessionCheck({ manager: tab(), locks: webLocks(), now, paused: (u) => u.refresh_token === 'r0' })()
  assert.equal(shared.requests, 0)
})

test('renew: a prompt=none redirect that says whose sign-in it is; not twice within a minute of an answer', async () => {
  const manager = fakeManager(), s = storage()
  let t = 1_000_000_000
  const sso = createSso({ manager, storage: s, location: loc(), now: () => t })
  assert.equal(await sso.canRenew(), true)
  await sso.renew({ profile: { sub: 'gm' } })
  assert.deepEqual(manager.calls, [['signin', { prompt: 'none', url_state: '/?module=m1', state: { renewing: 'gm' } }]])
  assert.equal(await sso.trySilent(), false) // no second question if the answer is no session
  assert.equal(await sso.canRenew(), true) // cut short before an answer: may try again
  manager.signinRedirectCallback = async () => ({ url_state: '/?module=m1', state: { renewing: 'gm' }, profile: { sub: 'gm' } })
  assert.equal(await sso.completeLogin(), '/?module=m1')
  assert.equal(await sso.canRenew(), false)
  t += 61_000
  assert.equal(await sso.canRenew(), true)

  assert.equal(await createSso({ manager: fakeManager({ endSession: null }), storage: storage(), location: loc() }).canRenew(), false)
  const broken = { getItem: () => { throw new Error('denied') } }
  assert.equal(await createSso({ manager, storage: broken, location: loc() }).canRenew(), false)
  manager.metadataService.getEndSessionEndpoint = async () => { throw new Error('offline') }
  await assert.rejects(sso.canRenew(), /offline/)
})

test('back from a renewal, only the same account stays signed in; a plain sign-in keeps anyone', async () => {
  const none = Object.assign(new Error('login_required'), { error: 'login_required' })
  const from = async (answer) => {
    const s = storage()
    const manager = fakeManager({ callback: async () => { if (answer instanceof Error) throw answer; return answer } })
    return [await createSso({ manager, storage: s, location: loc() }).completeLogin(), manager.calls, Boolean(s.getItem(RENEWED_KEY))]
  }
  const back = { url_state: '/?run=r1', state: { renewing: 'gm' } }
  assert.deepEqual(await from({ ...back, profile: { sub: 'gm' } }), ['/?run=r1', [], true])
  assert.deepEqual(await from({ ...back, profile: { sub: 'other' } }), ['/?run=r1', [['remove']], true])
  assert.deepEqual(await from(Object.assign(none, back)), ['/?run=r1', [['remove']], true])
  assert.deepEqual(await from({ url_state: '/?run=r1', profile: { sub: 'other' } }), ['/?run=r1', [], false])

  // The first silent try finding no session doesn't start the minute.
  assert.deepEqual(await from(Object.assign(new Error('login_required'), { error: 'login_required', url_state: '/' })), ['/', [], false])
  const s = storage() // the code exchange fails: the error has no state
  const failed = createSso({ manager: fakeManager({ callback: async () => { throw new Error('Failed to fetch') } }), storage: s, location: loc() })
  await assert.rejects(failed.completeLogin(), /Failed to fetch/)
  assert.equal(await failed.canRenew(), false)
})

test('while the GM is asked to renew, an expired token does not sign them out', async () => {
  const signedOut = []
  let waiting = true
  const expired = expiredHandler({ run: async () => {}, getUser: async () => null, cb: (u) => signedOut.push(u), waiting: () => waiting })
  await expired()
  assert.deepEqual(signedOut, [])
  waiting = false
  await expired()
  assert.deepEqual(signedOut, [null])
})

test('a check within 5 s of a refresh makes no request; one 10 s after does', async () => {
  const { shared, tab } = tabs({ expiresIn: 900 - 3 })
  await createSessionCheck({ manager: tab(), locks: webLocks(), now })()
  assert.equal(shared.requests, 0)
  const older = tabs({ expiresIn: 900 - 10 }) // e.g. back from signing out in Let's Roll
  await createSessionCheck({ manager: older.tab(), locks: webLocks(), now })()
  assert.equal(older.shared.requests, 1)
})

test('a user with no refresh token is left alone (no iframe sign-in on focus)', async () => {
  const { shared, tab } = tabs()
  shared.user.refresh_token = undefined
  await createSessionCheck({ manager: tab(), locks: webLocks(), now })()
  assert.equal(shared.requests, 0)
})

test('no user (quick mode, or not signed in) is left alone: no sign-out event', async () => {
  const { shared, tab } = tabs()
  shared.user = null
  const t = tab()
  await createSessionCheck({ manager: t, locks: webLocks(), now })()
  assert.deepEqual(t.calls, [])
})

const keeper = ({ user = { expires_at: NOW + 600 }, check = async () => {}, waiting } = {}) => {
  const win = { l: {}, timers: [], cleared: 0 }
  win.addEventListener = (n, f) => (win.l[n] = f)
  win.removeEventListener = (n) => delete win.l[n]
  win.setTimeout = (f, ms) => (win.timers.push(ms), win.timers.length)
  win.clearTimeout = () => win.cleared++
  const doc = { l: {}, visibilityState: 'hidden' }
  doc.addEventListener = (n, f) => (doc.l[n] = f)
  doc.removeEventListener = (n) => delete doc.l[n]
  const manager = {
    user,
    calls: [],
    getUser: async () => manager.user,
    removeUser: async () => manager.calls.push('remove'),
    events: { addUserLoaded: (h) => (manager.loaded = h), removeUserLoaded: (h) => manager.calls.push(['unloadedOff', h === manager.loaded]) },
  }
  let checks = 0
  const k = keepSessionFresh({ manager, checkSession: async () => (checks++, check()), win, doc, userKey: 'oidc.user:A:eb', waiting, now })
  return { win, doc, manager, checks: () => checks, ...k }
}
const tick = () => new Promise((r) => setTimeout(r, 0))
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick()
}

test('the check runs on load with a stored user, and when the tab comes back into view', async () => {
  const k = keeper()
  await settle()
  assert.equal(k.checks(), 1)
  k.doc.l.visibilitychange()
  assert.equal(k.checks(), 1) // still hidden
  k.doc.visibilityState = 'visible'
  k.doc.l.visibilitychange()
  await settle()
  assert.equal(k.checks(), 2)
  const none = keeper({ user: null })
  await settle()
  assert.equal(none.checks(), 0) // no stored user: the once-per-tab prompt=none covers it
  assert.deepEqual(none.win.timers, []) // and no timer
})

test('the timer fires a minute before expiry, at least 30 s out', async () => {
  const k = keeper({ user: { expires_at: NOW + 600 } })
  await settle()
  assert.equal(k.win.timers.at(-1), 540_000)
  const soon = keeper({ user: { expires_at: NOW + 10 } })
  await settle()
  assert.equal(soon.win.timers.at(-1), 30_000)
})

test('failing checks keep rescheduling, backing off to 5 min, and a success resets it', quiet(async () => {
  let fail = true
  const k = keeper({ user: { expires_at: NOW - 100 }, check: async () => { if (fail) throw new Error('offline') } })
  await settle()
  for (let i = 0; i < 5; i++) await k.run()
  assert.deepEqual(k.win.timers, [30_000, 60_000, 120_000, 240_000, 300_000, 300_000])
  fail = false
  await k.run()
  assert.equal(k.win.timers.at(-1), 30_000)
}))

test('a user removed in another tab, or storage cleared, signs this tab out; a refresh there re-times this one', async () => {
  const k = keeper()
  await settle()
  const timers = k.win.timers.length
  k.win.l.storage({ key: 'other', newValue: null })
  assert.deepEqual(k.manager.calls, [])
  k.win.l.storage({ key: 'oidc.user:A:eb', newValue: '{"expires_at":1}' })
  await settle()
  assert.equal(k.win.timers.length, timers + 1)
  k.win.l.storage({ key: 'oidc.user:A:eb', newValue: null })
  k.win.l.storage({ key: null, newValue: null })
  await settle()
  assert.deepEqual(k.manager.calls, ['remove', 'remove'])
})

test('34y24: while the GM is asked to renew, a refresh in another tab is taken at once', async () => {
  const k = keeper({ waiting: () => true })
  await settle()
  const before = k.checks()
  k.win.l.storage({ key: 'oidc.user:A:eb', newValue: '{"expires_at":1}' })
  assert.equal(k.checks(), before + 1)
})

test('UserLoaded re-times the timer; stop clears it and every listener', async () => {
  const k = keeper()
  await settle()
  k.manager.user = { expires_at: NOW + 900 }
  k.manager.loaded()
  await settle()
  assert.equal(k.win.timers.at(-1), 840_000)
  const cleared = k.win.cleared
  k.stop()
  assert.equal(k.win.cleared, cleared + 1)
  assert.equal(k.win.l.storage, undefined)
  assert.equal(k.doc.l.visibilitychange, undefined)
  assert.deepEqual(k.manager.calls.at(-1), ['unloadedOff', true])
})

test('an expired token signs out only if no valid user is left after the refresh', quiet(async () => {
  const outcome = async (getUser) => {
    const got = []
    await expiredHandler({ run: async () => {}, getUser, cb: (u) => got.push(u) })()
    return got
  }
  assert.deepEqual(await outcome(async () => ({ access_token: 't' })), []) // refreshed: stays signed in
  assert.deepEqual(await outcome(async () => null), [null]) // refused, offline or no refresh token
  assert.deepEqual(await outcome(async () => { throw new Error('storage') }), [null]) // can't tell: sign out, logged
}))

// jgtn: an expired stored user waits for the load check (the locked refresh) before
// load decides; the app tries prompt=none only with nothing renewable stored.
test('loadUser: waits for the load refresh, then reads what it left', async () => {
  let user = { expired: true, refresh_token: 'rt' }
  let release
  const ready = new Promise((r) => (release = r))
  const manager = { getUser: async () => user }
  const p = loadUser({ manager, ready, wait: () => new Promise(() => {}) })
  let settled = false
  p.then(() => (settled = true))
  await new Promise((r) => setTimeout(r, 5))
  assert.equal(settled, false) // still waiting on the refresh
  user = { expired: false, id: 'b' }
  release()
  assert.deepEqual(await p, { user, stored: true })
})

test('loadUser: fresh as is; a failed refresh keeps it stored; refused, missing, unreadable or unrenewable is not stored', async () => {
  const done = Promise.resolve()
  const at = (u) => ({ getUser: async () => u })
  const fresh = { expired: false }
  assert.deepEqual(await loadUser({ manager: at(fresh), ready: new Promise(() => {}) }), { user: fresh, stored: true }) // never waits
  assert.deepEqual(await loadUser({ manager: at({ expired: true, refresh_token: 'rt' }), ready: done }), { user: null, stored: true }) // network: kept
  assert.deepEqual(await loadUser({ manager: at(null), ready: done }), { user: null, stored: false }) // invalid_grant removed it, or none
  assert.deepEqual(await loadUser({ manager: { getUser: async () => Promise.reject(new Error('x')) }, ready: done }), { user: null, stored: false })
  assert.deepEqual(await loadUser({ manager: at({ expired: true }), ready: done }), { user: null, stored: false }) // no refresh token: prompt=none may run
})

test('loadUser: a refresh stuck behind another tab\'s lock gives up after the cap', async () => {
  const manager = { getUser: async () => ({ expired: true, refresh_token: 'rt' }) }
  let waited
  const r = await loadUser({ manager, ready: new Promise(() => {}), timeoutMs: 7, wait: async (ms) => (waited = ms) })
  assert.equal(waited, 7)
  assert.deepEqual(r, { user: null, stored: true })
})

test('keepSessionFresh: ready settles once the load check has run', async () => {
  let checks = 0
  const mgr = { getUser: async () => ({ expires_at: 1, refresh_token: 'rt' }), events: { addUserLoaded() {}, removeUserLoaded() {} } }
  const s = keepSessionFresh({ manager: mgr, checkSession: async () => checks++, win: { setTimeout: () => 0, clearTimeout() {}, addEventListener() {}, removeEventListener() {} }, doc: { addEventListener() {}, removeEventListener() {} }, userKey: 'k', now: () => 0 })
  await s.ready
  assert.equal(checks, 1)
  s.stop()
})
