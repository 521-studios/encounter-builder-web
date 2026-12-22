// Single sign-on against auth-service (521-architect sso.md). A provider whose
// discovery has an end_session endpoint is auth-service; lets-roll's Doorkeeper
// (prod until the cut-over) has none, so there sign-out stays local and no silent
// sign-in is tried.
export const SILENT_KEY = 'eb.silentSignin'
// A prompt=none answer meaning "no session here": land where the GM was, signed out.
const NO_SESSION = new Set(['login_required', 'interaction_required', 'consent_required', 'account_selection_required'])

// Only a same-origin path is restored after a redirect.
const safePath = (p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') ? p : '/')

export function createSso({ manager, storage, location }) {
  const endSession = () => manager.metadataService.getEndSessionEndpoint().catch(() => null)
  return {
    // Once per tab: a top-level prompt=none redirect. True when it navigated away.
    async trySilent() {
      try {
        if (storage.getItem(SILENT_KEY)) return false
        storage.setItem(SILENT_KEY, '1')
      } catch {
        return false // no sessionStorage: a loop guard we can't keep, so don't start
      }
      if (!(await endSession())) return false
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
    // where the provider can't. Either way the next load won't sign straight back in.
    async logout() {
      try { storage.setItem(SILENT_KEY, '1') } catch { /* non-fatal */ }
      const user = await manager.getUser()
      if (await endSession()) {
        return manager.signoutRedirect({ id_token_hint: user?.id_token, post_logout_redirect_uri: `${location.origin}/` })
      }
      await manager.removeUser()
      location.assign('/')
    },
    // A refresh refused with invalid_grant means the session ended (a sign-out in
    // any 521 app): drop the user, which shows the signed-out view.
    watchRefresh() {
      const h = (e) => {
        if (e?.error === 'invalid_grant') manager.removeUser()
      }
      manager.events.addSilentRenewError(h)
      return () => manager.events.removeSilentRenewError(h)
    },
  }
}
