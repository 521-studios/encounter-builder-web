// Single sign-on against auth-service (521-architect sso.md). A provider whose
// discovery has an end_session endpoint is auth-service; lets-roll's Doorkeeper
// (prod until the cut-over) has none, so there sign-out stays local and no silent
// sign-in is tried.
export const SILENT_KEY = 'eb.silentSignin'
// A prompt=none answer meaning "no session here": land where the GM was, signed out.
const NO_SESSION = new Set(['login_required', 'interaction_required', 'consent_required', 'account_selection_required'])

// Only a same-origin path is restored after a redirect.
const safePath = (p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : '/')

export const PARTIAL_SIGNOUT =
  "Signed out of Encounter Builder only. The sign-in service couldn't be reached, so your other 521 apps may still be signed in: sign out in each of them."
// Set just before end_session; the sign-in screen shows auth's line once (as PT #67).
export const SIGNED_OUT_KEY = 'eb.signedOutEverywhere'
export const SIGNED_OUT_NOTE = "You're signed out of every 521 Studios app in this browser."

// True once after a sign-out everywhere; clears the flag.
export function takeSignedOut(storage) {
  try {
    const v = storage.getItem(SIGNED_OUT_KEY)
    storage.removeItem(SIGNED_OUT_KEY)
    return Boolean(v)
  } catch {
    return false
  }
}

export function createSso({ manager, storage, location }) {
  // Resolves undefined when the provider has no end_session; rejects when discovery fails.
  const endSession = () => manager.metadataService.getEndSessionEndpoint()
  return {
    // Once per tab: a top-level prompt=none redirect. True when it navigated away.
    async trySilent() {
      try {
        if (storage.getItem(SILENT_KEY)) return false
        storage.setItem(SILENT_KEY, '1')
      } catch {
        return false // no sessionStorage: a loop guard we can't keep, so don't start
      }
      if (!(await endSession().catch(() => null))) return false // can't reach it: stay signed out
      await manager.signinRedirect({ prompt: 'none', url_state: location.pathname + location.search })
      return true
    },
    // On /auth/callback. Returns the path to land on; throws a real sign-in failure.
    async completeLogin() {
      try {
        return safePath((await manager.signinRedirectCallback())?.url_state)
      } catch (e) {
        if (NO_SESSION.has(e?.error)) return safePath(e.url_state)
        throw e
      }
    },
    // Signs out of every 521 app in this browser (end_session), or only this one
    // where the provider has no end_session. Either way the next load won't sign
    // straight back in. Throws PARTIAL_SIGNOUT when EB is signed out but the
    // provider couldn't be reached, so the GM knows the other apps aren't.
    async logout() {
      try { storage.setItem(SILENT_KEY, '1') } catch { /* non-fatal */ }
      const user = await manager.getUser().catch(() => null)
      const partial = async () => {
        await manager.removeUser().catch(() => {})
        throw new Error(PARTIAL_SIGNOUT)
      }
      let end
      try {
        end = await endSession()
      } catch {
        return partial()
      }
      if (!end) {
        await manager.removeUser()
        location.assign('/')
        return
      }
      try { storage.setItem(SIGNED_OUT_KEY, '1') } catch { /* non-fatal: no note */ }
      try {
        await manager.signoutRedirect({
          id_token_hint: user?.id_token,
          post_logout_redirect_uri: `${location.origin}/`,
          extraQueryParams: { client_id: manager.settings.client_id }, // the library drops it beside a hint; sso.md sends both
        })
      } catch {
        try { storage.removeItem(SIGNED_OUT_KEY) } catch { /* non-fatal */ }
        return partial()
      }
    },
  }
}

// xhiy: the access token lives 15 min. A user with more than that minus 30 s left
// was refreshed by another tab just now, so this tab doesn't refresh again.
const FRESH_FOR = 15 * 60 - 30

// One refresh at a time across every tab. Refresh tokens are single use (rotated)
// and the user lives in localStorage, shared by every tab, so two tabs refreshing
// together would leave the loser with invalid_grant: a spurious sign-out. The
// refresh also asks auth-service whether the SSO session still stands, so a
// sign-out in another app shows here on the next focus or load.
export function createSessionCheck({ manager, locks, now = () => Date.now() / 1000 }) {
  const check = async () => {
    const u = await manager.getUser()
    if (!u) return manager.removeUser() // gone in another tab: show signed out
    if (u.expires_at - now() > FRESH_FOR) return
    // No refresh token: signinSilent would fall back to a hidden-iframe sign-in. Not on
    // every focus; the token just runs out as it always did.
    if (!u.refresh_token) return
    try {
      await manager.signinSilent() // the refresh_token grant: one POST, no redirect
    } catch (e) {
      // Only a refused grant (session ended) signs out; a network error or 5xx
      // keeps the user, and the next trigger tries again.
      if (e?.error === 'invalid_grant') await manager.removeUser()
    }
  }
  return () => (locks ? locks.request('oidc-refresh', check) : check())
}

// Runs the check on load (with a stored user), when the tab comes back into view,
// and a minute before the token expires (in place of automaticSilentRenew). A user
// removed in another tab shows as signed out here at once (the storage event).
export function keepSessionFresh({ manager, checkSession, win, doc, userKey, now = () => Date.now() / 1000 }) {
  let timer
  const schedule = async () => {
    win.clearTimeout(timer)
    const u = await manager.getUser().catch(() => null)
    // At least 30 s apart, so a check that keeps failing (offline) can't spin.
    if (u?.expires_at) timer = win.setTimeout(run, Math.max(30, u.expires_at - 60 - now()) * 1000)
  }
  const run = () => checkSession().catch(() => {}).finally(schedule)
  const onVisible = () => doc.visibilityState === 'visible' && run()
  const onStorage = (e) => {
    if (e.key !== userKey && e.key !== null) return // null: storage was cleared
    if (e.newValue == null) manager.removeUser().catch(() => {})
    else schedule() // another tab refreshed: time from its new expiry
  }
  doc.addEventListener('visibilitychange', onVisible)
  win.addEventListener('storage', onStorage)
  manager.events.addUserLoaded(schedule)
  manager.getUser().then((u) => u && run(), () => {})
  return () => {
    win.clearTimeout(timer)
    doc.removeEventListener('visibilitychange', onVisible)
    win.removeEventListener('storage', onStorage)
    manager.events.removeUserLoaded(schedule)
  }
}
