// Client for the Monster Lab API (/api/ml/*), same-origin through the edge (h1hn.20.5;
// 521-architect lab-creatures-elsewhere.md). The Lab takes EB's sign-in token on
// /search and /ref; request() sends it in X-Access-Token, as OAC requires.
import { request } from './client.js'
import { isAnon } from './anon.js'

const enc = encodeURIComponent
// Signed out, send no token: the Lab serves shared creatures tokenless but 401s a stale one.
const call = (path, opts, method = 'GET') => request(method, path, isAnon() ? { ...opts, tokenProvider: async () => null } : opts)

export const monsterLab = {
  // LabCreatureSearch's search(q, { scope, levelMin, levelMax }) -> the Lab's creatures.
  search: async (q, { scope = 'mine', levelMin, levelMax } = {}, opts) => {
    const params = new URLSearchParams({ q, scope, limit: '50' })
    if (levelMin) params.set('level_min', levelMin)
    if (levelMax) params.set('level_max', levelMax)
    return (await call(`/api/ml/search?${params}`, opts)).creatures
  },
  // The creature as a ContentRef to keep on the row: {game_id, version} when unchanged,
  // else {base, modifications, json}. 503: being rebuilt; 409: no finished block.
  ref: (id, opts) => call(`/api/ml/creatures/${enc(id)}/ref`, opts),
  // What a record { name, base, steps } comes to: { replay, replay_error, json, … }. The Lab keeps nothing.
  replay: (record, opts) => call('/api/ml/replay', { ...opts, body: record }, 'POST'),
}

// What to tell the GM when a pick's /ref fails.
export function labRefError(err, name) {
  if (err?.status === 503) return `${name} is being rebuilt in Monster Lab. Try again in a moment.`
  if (err?.status === 409) return `${name} has no finished stat block yet.`
  return `Could not load ${name} from Monster Lab.`
}
