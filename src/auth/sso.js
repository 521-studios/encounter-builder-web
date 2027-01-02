// Single sign-on against auth-service (521-architect sso.md). If the provider's
// discovery has no end_session endpoint, sign-out stays local and no silent sign-in
// is tried.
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

// 34y24: when a renewal sent to auth-service was answered. Not when we left, so one cut short may try again.
export const RENEWED_KEY = 'eb.renewed'

export function createSso({ manager, storage, location, now = () => Date.now() }) {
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
    // 34y24: a page left while it refreshes loses the new refresh token, and the used one is then refused as
    // if the session had ended. Only auth-service knows which, so ask it with a prompt=none redirect. False
    // when we can't: no loop guard, no SSO, or it answered under a minute ago (a page always refused would loop).
    async canRenew() {
      try {
        if (Math.abs(now() - Number(storage.getItem(RENEWED_KEY))) < 60_000) return false
        storage.setItem(SILENT_KEY, '1') // also proves the guards can be kept
      } catch {
        return false
      }
      return Boolean(await endSession()) // unreachable: rejects, so the user is kept and it's tried again
    },
    // The stored user stays until the answer: other tabs are still using it.
    renew(user) {
      try { storage.setItem(SILENT_KEY, '1') } catch { /* asked by the GM's own click */ } // its answer is the answer: no silent try after it
      return manager.signinRedirect({ prompt: 'none', url_state: location.pathname + location.search, state: { renewing: user.profile.sub } })
    },
    // On /auth/callback. Returns the path to land on; throws a real sign-in failure.
    async completeLogin() {
      const answer = await manager.signinRedirectCallback().catch((e) => e)
      const renewing = answer?.state?.renewing
      const failed = answer instanceof Error && !NO_SESSION.has(answer.error)
      // Any failure too: a failed code exchange doesn't say it was a renewal, and could repeat.
      if (renewing || failed) {
        try { storage.setItem(RENEWED_KEY, String(now())) } catch { /* canRenew then answers no */ }
      }
      if (failed) throw answer
      // No session, or someone else's: the renewed user is signed out.
      if (renewing && answer.profile?.sub !== renewing) await manager.removeUser()
      return safePath(answer?.url_state)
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

// xhiy: the access token lives 15 min. One with more than that minus 5 s left was
// refreshed just now (by a tab queued ahead on the lock, or a load right before a
// visibilitychange), so it isn't refreshed again. Only 5 s: a sign-out in another
// app a few seconds ago must still show here (521-Auth).
const FRESH_FOR = 15 * 60 - 5

// One refresh at a time across every tab. Refresh tokens are single use (rotated)
// and the user lives in localStorage, shared by every tab, so two tabs refreshing
// together would leave the loser with invalid_grant: a spurious sign-out. The
// refresh also asks auth-service whether the SSO session still stands, so a
// sign-out in another app shows here on the next focus or load. Rejects when the
// refresh failed for any other reason (the user is kept). A refused refresh goes to
// renew(user), which answers false when it can't help; only then is the user signed out.
// `paused(user)`: true when no check may run (34y24, see oidc.js).
// force: refresh however new the token is, for a list of apps that may just have changed (04mpl.6).
export function createSessionCheck({ manager, locks, renew = async () => false, paused = () => false, now = () => Date.now() / 1000 }) {
  const check = async (force) => {
    const u = await manager.getUser()
    // No user: nothing to check. Not removeUser: that raises UserUnloaded, which would
    // throw a quick-mode GM (no OIDC user) back to sign-in. The storage event covers
    // a user removed in another tab.
    if (!u || paused(u)) return
    if (!force && u.expires_at - now() > FRESH_FOR) {
      manager.events.load(u) // another tab's tokens: move this tab's expiry timer onto them
      return
    }
    // No refresh token: signinSilent would fall back to a hidden-iframe sign-in. Not on
    // every focus; the token just runs out as it always did.
    if (!u.refresh_token) return
    try {
      await manager.signinSilent() // the refresh_token grant: one POST, no redirect
    } catch (e) {
      if (e?.error !== 'invalid_grant') throw e // network, 5xx: keep the user
      const still = await manager.getUser()
      if (!still) return // signed out here since: don't sign back in
      if (still.refresh_token !== u.refresh_token) return manager.events.load(still) // signed in anew since
      if (await renew(still)) return
      console.info('Session ended (refresh refused: invalid_grant); signing out')
      await manager.removeUser()
    }
  }
  return (force = false) => (locks ? locks.request('oidc-refresh', () => check(force)) : check(force))
}

// 04mpl.6: a new access token now. Throws if there's none.
export const createRenewal = ({ getUser, check }) => async () => {
  const old = (await getUser())?.access_token
  await check(true)
  const u = await getUser()
  if (!u || u.access_token === old) throw new Error('the sign-in was not renewed')
  return u.access_token
}

// Runs the check on load (with a stored user), when the tab comes back into view,
// and a minute before the token expires (in place of automaticSilentRenew). A user
// removed in another tab shows as signed out here at once (the storage event).
// Returns { run, stop }: run checks now (oidc.js runs it when the token expires).
export function keepSessionFresh({ manager, checkSession, win, doc, userKey, waiting = () => false, now = () => Date.now() / 1000 }) {
  let timer
  let failures = 0
  const schedule = async () => {
    win.clearTimeout(timer)
    const u = await manager.getUser().catch((e) => console.warn('Session: could not read the user', e))
    if (!u?.expires_at) return
    // Failing checks back off from 30 s to 5 min, so an offline tab can't spin.
    const floor = Math.min(30 * 2 ** Math.max(0, failures - 1), 300)
    timer = win.setTimeout(run, Math.max(floor, u.expires_at - 60 - now()) * 1000)
  }
  const run = () =>
    checkSession()
      .then(
        () => (failures = 0),
        (e) => {
          failures++
          console.warn(`Session refresh failed (${failures} in a row); keeping the session and retrying`, e)
        },
      )
      .finally(schedule)
  const onVisible = () => doc.visibilityState === 'visible' && run()
  const onStorage = (e) => {
    if (e.key !== userKey && e.key !== null) return // null: storage was cleared
    if (e.newValue == null) manager.removeUser().catch((err) => console.warn('Session: could not sign out this tab', err))
    else if (waiting()) run() // another tab renewed: take its tokens now, and drop the notice
    else schedule() // another tab refreshed: time from its new expiry
  }
  doc.addEventListener('visibilitychange', onVisible)
  win.addEventListener('storage', onStorage)
  manager.events.addUserLoaded(schedule)
  // The load check: settles when a stored user has been checked (refreshed if due).
  const ready = manager.getUser().then(
    (u) => u && run(),
    (e) => console.warn('Session: could not read the user', e),
  )
  return {
    run,
    ready,
    stop() {
      win.clearTimeout(timer)
      doc.removeEventListener('visibilitychange', onVisible)
      win.removeEventListener('storage', onStorage)
      manager.events.removeUserLoaded(schedule)
    },
  }
}

// An expired token isn't a sign-out until a refresh fails: a tab waking from sleep
// sees AccessTokenExpired before its refresh lands. Refresh first (success raises
// UserLoaded); only with no valid user after it is the GM shown signed out. Not while
// `waiting` for the GM to renew (34y24): reading an expired user raises this event again
// a second later, and signing out would close the editor over their unsaved work.
export function expiredHandler({ run, getUser, cb, waiting = () => false }) {
  return () =>
    waiting() ? Promise.resolve() : run()
      .then(getUser)
      .then((u) => u || waiting() || cb(null))
      .catch((e) => {
        console.warn('Session: could not re-check an expired token; signing out', e)
        cb(null)
      })
}

// jgtn (521-Auth): on load, an expired stored user waits for keepSessionFresh's load
// check (`ready`: the refresh, under the cross-tab lock) before the app decides, so the
// app never treats it as "no user" and starts a prompt=none redirect beside the
// refresh. One refresh per load, not two. The wait is capped (another tab may hold the
// lock on a stalled request); then the user is read as it is. `stored`: a user is kept
// that a refresh could still renew (it failed on the network, not invalid_grant): the
// app shows sign-in rather than redirecting. Only otherwise does prompt=none run.
export async function loadUser({ manager, ready, timeoutMs = 10000, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const read = () => manager.getUser().catch(() => null)
  if ((await read())?.expired) await Promise.race([ready, wait(timeoutMs)])
  const u = await read()
  if (u && !u.expired) return { user: u, stored: true }
  return { user: null, stored: Boolean(u?.refresh_token) }
}
