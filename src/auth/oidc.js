// OIDC Authorization Code + PKCE against auth-service (VITE_OIDC_AUTHORITY).
//
// It issues RS256 JWT *access tokens* with aud = the client_id, verifiable via
// the provider's JWKS: the token the cluster APIs (encounter-builder-api)
// verify. So the bearer we send to the API is `user.access_token`, not the
// id_token. Access tokens expire in 15 min and refresh tokens are issued
// (auth-service always adds offline_access); keepSessionFresh (sso.js) refreshes
// them, one tab at a time, to keep a session across a long sitting.
import { UserManager, WebStorageStateStore } from 'oidc-client-ts'
import { config } from '../config.js'
import { isAnon } from '../api/anon.js'
import { createImpersonation } from './impersonation.js'
import { createSso, takeSignedOut, createSessionCheck, createRenewal, keepSessionFresh, expiredHandler, loadUser as loadStoredUser } from './sso.js'

if (!config.authority) {
  // Fail loud: a missing authority silently breaks login otherwise.
  throw new Error('VITE_OIDC_AUTHORITY is required (the OIDC issuer URL)')
}

// Derived from the current origin so the same build works on localhost, staging,
// and prod — each origin's /auth/callback is a registered redirect on the provider.
const redirectUri = `${window.location.origin}/auth/callback`

const userManager = new UserManager({
  authority: config.authority, // discovery at ${authority}/.well-known/openid-configuration
  client_id: config.clientId,
  redirect_uri: redirectUri,
  response_type: 'code', // PKCE is applied automatically for the code flow
  scope: 'openid',
  automaticSilentRenew: false, // keepSessionFresh renews, under a cross-tab lock (xhiy)
  userStore: new WebStorageStateStore({ store: window.localStorage }),
})

const sso = createSso({ manager: userManager, storage: window.sessionStorage, location: window.location })

// 34y24. Unsaved work, which a redirect would lose: App says what that is, and shows that
// the sign-in needs renewing. waitingOn: the refused token the GM has been told about.
let unsaved = async () => false
let onWaiting = () => {}
let waitingOn = null
const wait = (token) => {
  waitingOn = token
  onWaiting(Boolean(token))
}
export function onRenewal(isUnsaved, cb) {
  unsaved = isUnsaved
  onWaiting = cb
}
export const renewSignIn = async () => {
  const u = await userManager.getUser()
  return u ? sso.renew(u) : login()
}
async function renew(u) {
  if (isAnon()) return false // the quick builder never redirects
  if (await unsaved()) {
    wait(u.refresh_token) // before canRenew: signing out would lose the work
    return true
  }
  if (!(await sso.canRenew())) return false
  // The page goes. If the GM stops that, this never settles, and we hold the lock.
  await Promise.race([sso.renew(u), new Promise((r) => setTimeout(r, 10_000))])
  return true
}
const waiting = () => waitingOn !== null
userManager.events.addUserLoaded(() => wait(null))
userManager.events.addUserUnloaded(() => wait(null))

const checkSession = createSessionCheck({
  manager: userManager,
  locks: navigator.locks,
  renew,
  // On the callback page the code is about to replace a user whose refresh token is used up.
  // And a refused token isn't sent again while the GM is asked.
  paused: (u) => window.location.pathname === '/auth/callback' || (waiting() && u.refresh_token === waitingOn),
})
export const refreshAccessToken = createRenewal({ getUser, check: checkSession })

const session = keepSessionFresh({
  manager: userManager,
  checkSession,
  waiting,
  win: window,
  doc: document,
  userKey: `oidc.user:${config.authority}:${config.clientId}`, // oidc-client-ts's storage key
})
export const trySilentLogin = () => sso.trySilent()
export const loadUser = () => loadStoredUser({ manager: userManager, ready: session.ready })
export const tookSignedOut = () => takeSignedOut(window.sessionStorage)

export function onUserChange(cb) {
  // Keep the exact handler references so the returned cleanup actually
  // unsubscribes (oidc-client-ts removes listeners by identity).
  const onLoaded = (u) => cb(u)
  const onGone = () => cb(null)
  const onExpired = expiredHandler({ run: session.run, getUser, cb, waiting })
  userManager.events.addUserLoaded(onLoaded)
  userManager.events.addUserUnloaded(onGone)
  userManager.events.addAccessTokenExpired(onExpired)
  return () => {
    userManager.events.removeUserLoaded(onLoaded)
    userManager.events.removeUserUnloaded(onGone)
    userManager.events.removeAccessTokenExpired(onExpired)
  }
}

// switching asks for the password again: without it the same account comes straight back.
export function login(back = window.location.pathname + window.location.search, { switching = false } = {}) {
  return userManager.signinRedirect({ url_state: back, ...(switching ? { prompt: 'login' } : {}) }) // the page they were on, unless told
}

// Called on /auth/callback: exchanges the code (+ PKCE verifier) for tokens and
// returns the path to land on.
export function completeLogin() {
  return sso.completeLogin()
}

export async function logout() {
  impersonation.stop()
  return sso.logout()
}

export async function getUser() {
  const user = await userManager.getUser()
  return user && !user.expired ? user : null
}

export const impersonation = createImpersonation({
  storage: window.sessionStorage,
  fetchImpl: (...a) => fetch(...a),
  tokenEndpoint: () => userManager.metadataService.getTokenEndpoint(),
  clientId: config.clientId,
})

// The impersonated session ({token, sub, act}) or null. When auth-service has
// ended it, reload so the whole app drops back to the impersonator's own view.
export async function getImpersonation() {
  if (!impersonation.active()) return null
  const user = await getUser()
  try {
    return await impersonation.session(user?.access_token, user?.profile.sub)
  } catch (e) {
    if (e.ended) window.location.reload()
    throw e
  }
}

export function stopImpersonation() {
  impersonation.leave(window)
}

// An email for the header and banner. /userinfo answers an impersonated token as the target.
export async function userinfoEmail(token) {
  const res = await fetch(await userManager.metadataService.getUserInfoEndpoint(), {
    headers: { Authorization: `Bearer ${token}` },
  })
  return res.ok ? (await res.json()).email : null
}

// While impersonating, every API call carries the impersonated token, never the
// impersonator's own (a failed exchange fails the call rather than acting as them).
export async function getAccessToken() {
  if (impersonation.active()) return (await getImpersonation())?.token ?? null
  const user = await getUser()
  return user ? user.access_token : null
}
