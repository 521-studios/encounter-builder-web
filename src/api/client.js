// Thin client for the encounter-builder-api (/api/app/*). The bearer rides in
// X-Access-Token, not Authorization: behind CloudFront OAC the Authorization
// header is overwritten by the OAC SigV4 signature, so the API reads the token
// from X-Access-Token (forwarded untouched by the origin-request-policy). This
// works identically for local dev (Vite proxies /api to the staging edge).
import { config } from '../config.js'
import { getToken } from './token.js'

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

// tokenProvider is injectable for testing; defaults to the wired OIDC session.
export async function request(method, path, { body, tokenProvider = getToken, fetchImpl = fetch } = {}) {
  const token = await tokenProvider()
  const bodyStr = body !== undefined ? JSON.stringify(body) : undefined
  const headers = buildHeaders(token, { json: bodyStr !== undefined })
  if (bodyStr !== undefined) {
    headers['x-amz-content-sha256'] = await bodyHash(bodyStr) // required for OAC SigV4 on bodied requests
  }
  const res = await fetchImpl(config.apiBase + path, { method, headers, body: bodyStr })
  if (!res.ok) throw new ApiError(res.status, await parseBody(res))
  return res.status === 204 ? null : parseBody(res)
}

const enc = encodeURIComponent
export const api = {
  me: (opts) => request('GET', '/api/app/me', opts),
  // oxgu.2: a module is authored content; a run is one group's play-through of it.
  modules: (opts) => request('GET', '/api/app/modules', opts),
  module: (id, opts) => request('GET', `/api/app/modules/${enc(id)}`, opts),
  createModule: (name, opts) => request('POST', '/api/app/modules', { body: { name }, ...opts }),
  // body: { name, source }; source is omit-keeps, null clears (gql1.1).
  updateModule: (id, body, opts) => request('PUT', `/api/app/modules/${enc(id)}`, { body, ...opts }),
  // b9wd: refused (409) while the module has runs; delete those first.
  deleteModule: (id, opts) => request('DELETE', `/api/app/modules/${enc(id)}`, opts),
  runs: (opts) => request('GET', '/api/app/runs', opts),
  run: (id, opts) => request('GET', `/api/app/runs/${enc(id)}`, opts),
  createRun: (moduleId, name, opts) => request('POST', '/api/app/runs', { body: { module_id: moduleId, name }, ...opts }),
  // patch: any of { name, lets_roll_game_id, party_id }; "" unlinks.
  updateRun: (id, patch, opts) => request('PUT', `/api/app/runs/${enc(id)}`, { body: patch, ...opts }),
  // b9wd: the run and its play state; its module stays.
  deleteRun: (id, opts) => request('DELETE', `/api/app/runs/${enc(id)}`, opts),
}
