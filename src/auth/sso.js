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
    // A refresh refused with invalid_grant means the session ended (a sign-out in
    // any 521 app): drop the user, which shows the signed-out view.
    watchRefresh() {
      const h = (e) => {
        if (e?.error === 'invalid_grant') manager.removeUser().catch(() => {})
      }
      manager.events.addSilentRenewError(h)
      return () => manager.events.removeSilentRenewError(h)
    },
  }
}
