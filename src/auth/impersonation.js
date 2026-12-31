// Impersonation (521-architect impersonation.md, "What each app does"). auth-service's
// /account sends an impersonator back with #impersonation_ticket=<jwt>; we trade that
// ticket plus their own access token for a 15-min token whose sub is the target and
// whose act.sub is them (RFC 8693). No refresh token: exchange again on expiry, which
// auth-service refuses once the session is ended or 1 h old. Node-safe (storage and
// fetch are injected) so it runs under `node --test`.
const KEY = 'eb.impersonation' // sessionStorage: this tab only, gone when it closes
const ENDED = 'eb.impersonation.ended'

// Pure: the JWT payload, unverified. Only for display and our own sub; the APIs verify.
export function claims(jwt) {
  try {
    const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(b64))
  } catch {
    return null
  }
}

// Pure: the ticket in a location hash, or null.
export function ticketFrom(hash) {
  return new URLSearchParams((hash || '').replace(/^#/, '')).get('impersonation_ticket')
}

export function createImpersonation({ storage, fetchImpl, tokenEndpoint, clientId, now = () => Date.now() }) {
  const load = () => {
    try {
      return JSON.parse(storage.getItem(KEY))
    } catch {
      return null
    }
  }
  const save = (s) => storage.setItem(KEY, JSON.stringify(s))
  let inflight = null
  let ended = null // the refusal, for the rest of this page: its calls must fail, not go out as the impersonator

  async function exchange(s, actorToken) {
    const res = await fetchImpl(await tokenEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        client_id: clientId,
        subject_token: s.ticket,
        subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
        actor_token: actorToken,
        actor_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        audience: clientId,
      }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok || !body.access_token) {
      const err = new Error(body.error_description || body.error || `token exchange failed: ${res.status}`)
      err.ended = body.error === 'invalid_grant' || body.error === 'unauthorized_client'
      throw err
    }
    if (ended) throw ended // it ended while this was in flight: don't bring it back
    const c = claims(body.access_token) || {}
    const next = { ...s, token: body.access_token, exp: (c.exp || 0) * 1000, sub: c.sub, act: c.act?.sub }
    save(next)
    return next
  }

  return {
    // Keep a ticket from the URL hash; returns the hash with it removed, or null if none.
    take(hash) {
      const ticket = ticketFrom(hash)
      if (!ticket) return null
      save({ ticket })
      storage.removeItem(ENDED)
      const rest = new URLSearchParams(hash.replace(/^#/, ''))
      rest.delete('impersonation_ticket')
      const left = rest.toString()
      return left ? `#${left}` : ''
    },
    active: () => !!ended || !!load()?.ticket,
    // The live session ({token, sub, act}), exchanging when the token is missing or
    // within 30 s of expiry. null when not impersonating. If auth-service says the
    // session is over, or it's another account's (actorSub: who is signed in now, 1rq8z),
    // it's dropped and marked ended; other errors propagate.
    async session(actorToken, actorSub) {
      const mine = (s) => {
        if (s.act && actorSub && s.act !== actorSub) throw Object.assign(new Error('The impersonation was started by another account.'), { ended: true })
        return s
      }
      if (ended) throw ended
      const s = load()
      if (!s?.ticket) return null
      try {
        mine(s)
        if (s.token && s.exp - now() > 30_000) return s
        if (!actorToken) return null
        inflight ??= exchange(s, actorToken).finally(() => (inflight = null))
        return mine(await inflight) // again: another account's call may have started it
      } catch (e) {
        if (e.ended) {
          storage.removeItem(KEY)
          storage.setItem(ENDED, '1')
          ended = new Error(e.message) // no .ended: one reload is enough
        }
        throw e
      }
    },
    // Signing out: the page is about to go, and until then its calls fail.
    stop() {
      storage.removeItem(KEY)
      ended = new Error('impersonation stopped')
    },
    // Reload as the impersonator. The session is dropped only once the page really goes:
    // if the GM answers "stay" to unsaved edits, this page is still the impersonated one.
    leave(win) {
      win.addEventListener('pagehide', () => {
        storage.removeItem(KEY)
        ended = new Error('impersonation stopped') // a last-moment save mustn't go out as the impersonator
      }, { once: true })
      win.location.reload()
    },
    // True once after a session was refused as ended (for a one-time notice).
    takeEnded() {
      const was = storage.getItem(ENDED) === '1'
      storage.removeItem(ENDED)
      return was
    },
  }
}
