// Thin client for the encounter-builder-api (/api/app/*). The bearer rides in
// X-Access-Token, not Authorization: behind CloudFront OAC the Authorization
// header is overwritten by the OAC SigV4 signature, so the API reads the token
// from X-Access-Token (forwarded untouched by the origin-request-policy). This
// works identically for local dev (Vite proxies /api to the staging edge).
import { config } from '../config.js'
import { getToken } from './token.js'
import { notOpen } from '../access.js'

export class ApiError extends Error {
  constructor(status, body) {
    super(`API request failed: ${status}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

// Pure: build request headers. Exported for unit testing.
export function buildHeaders(token, { json = false } = {}) {
  const headers = {}
  if (json) headers['Content-Type'] = 'application/json'
  if (token) headers['X-Access-Token'] = token
  return headers
}

// Hex SHA-256 of the request body. CloudFront OAC signs the Lambda Function URL
// request with SigV4; a bodied request MUST carry the payload hash in
// x-amz-content-sha256 or the OAC signature (which omits the body) mismatches
// and the Function URL rejects it with 403 before it reaches the app.
export async function bodyHash(bodyStr) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(bodyStr))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function parseBody(res) {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

// Told when the API refuses a change because Encounter Builder has been closed to this person (04mpl.6).
let closed = () => {}
export const onNotOpen = (cb) => (closed = cb)

// Writes on their way (byy2: closing the tab asks while there are any).
let writes = 0
export const writing = () => writes > 0
export const forgetWrites = () => (writes = 0) // the GM has agreed to lose them
export async function asWrite(fn) {
  writes++
  try {
    return await fn()
  } catch (e) {
    if (notOpen(e)) closed()
    throw e
  } finally {
    writes = Math.max(0, writes - 1)
  }
}

// tokenProvider is injectable for testing; defaults to the wired OIDC session.
export async function request(method, path, opts) {
  return method === 'GET' ? send(method, path, opts) : asWrite(() => send(method, path, opts))
}
// woq45: a read refused for too many requests is asked again twice, after the wait the answer names or a short one
// that differs per call, so those refused together don't come back together. A long wait is the GM's to choose.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
function waitFor(res, tries) {
  const named = Number(res.headers?.get('Retry-After')) * 1000 // a date isn't a number, so it's the short wait
  return Math.max(named || 0, 400 * 3 ** tries * (1 + Math.random()))
}
async function send(method, path, { body, tokenProvider = getToken, fetchImpl = fetch, wait = sleep } = {}, tries = 0) {
  const token = await tokenProvider()
  const bodyStr = body !== undefined ? JSON.stringify(body) : undefined
  const headers = buildHeaders(token, { json: bodyStr !== undefined })
  if (bodyStr !== undefined) {
    headers['x-amz-content-sha256'] = await bodyHash(bodyStr) // required for OAC SigV4 on bodied requests
  }
  const res = await fetchImpl(config.apiBase + path, { method, headers, body: bodyStr })
  const ms = res.status === 429 && method === 'GET' && tries < 2 && waitFor(res, tries)
  if (ms && ms <= 5000) {
    await wait(ms)
    return send(method, path, { body, tokenProvider, fetchImpl, wait }, tries + 1)
  }
  if (!res.ok) throw new ApiError(res.status, await parseBody(res))
  return res.status === 204 ? null : parseBody(res)
}

const enc = encodeURIComponent
export const api = {
  me: (opts) => request('GET', '/api/app/me', opts),
  // The Let's Roll games you're in: [{ id, name, am_gm }], ids as text.
  games: (opts) => request('GET', '/api/app/games', opts),
  // oxgu.2: a module is authored content; a run is one group's play-through of it.
  modules: (opts) => request('GET', '/api/app/modules', opts),
  module: (id, opts) => request('GET', `/api/app/modules/${enc(id)}`, opts),
  createModule: (name, opts) => request('POST', '/api/app/modules', { body: { name }, ...opts }),
  // b9wd: refused (409) while the module has runs; delete those first.
  deleteModule: (id, opts) => request('DELETE', `/api/app/modules/${enc(id)}`, opts),
  // 65f2k: sharing a module. A link's token goes only in a body, never an address.
  copyModule: (id, opts) => request('POST', `/api/app/modules/${enc(id)}/copy`, opts),
  leaveModule: (id, opts) => request('DELETE', `/api/app/modules/${enc(id)}/members/me`, opts),
  sharing: (id, opts) => request('GET', `/api/app/modules/${enc(id)}/sharing`, opts),
  // access: 'read' or 'write'.
  invite: (id, name, ownerName, access, opts) => request('POST', `/api/app/modules/${enc(id)}/invites`, { body: { name, access, owner_name: ownerName }, ...opts }),
  cancelInvite: (id, inviteId, opts) => request('DELETE', `/api/app/modules/${enc(id)}/invites/${enc(inviteId)}`, opts),
  setMemberAccess: (id, memberId, access, opts) => request('PUT', `/api/app/modules/${enc(id)}/members/${enc(memberId)}`, { body: { access }, ...opts }),
  removeMember: (id, memberId, opts) => request('DELETE', `/api/app/modules/${enc(id)}/members/${enc(memberId)}`, opts),
  lookAtInvite: (token, opts) => request('POST', '/api/app/invites/look', { body: { token }, ...opts }),
  acceptInvite: (token, name, opts) => request('POST', '/api/app/invites/accept', { body: { token, name }, ...opts }),
  // r8kxw: example modules, open to everyone. terms: the version of the text the owner ticked.
  examples: (opts) => request('GET', '/api/app/examples', opts),
  openModule: (id, body, opts) => request('PUT', `/api/app/modules/${enc(id)}/open`, { body, ...opts }),
  closeModule: (id, opts) => request('DELETE', `/api/app/modules/${enc(id)}/open`, opts),
  runs: (opts) => request('GET', '/api/app/runs', opts),
  run: (id, opts) => request('GET', `/api/app/runs/${enc(id)}`, opts),
  createRun: (moduleId, name, opts) => request('POST', '/api/app/runs', { body: { module_id: moduleId, name }, ...opts }),
  // patch: any of { name, lets_roll_game_id, party_id }; "" unlinks.
  updateRun: (id, patch, opts) => request('PUT', `/api/app/runs/${enc(id)}`, { body: patch, ...opts }),
  // b9wd: the run and its play state; its module stays.
  deleteRun: (id, opts) => request('DELETE', `/api/app/runs/${enc(id)}`, opts),
}
