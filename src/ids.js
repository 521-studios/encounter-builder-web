// pfsrd2's two ids for an entry (quck; 521-architect content-ref.md, "Entry ids"). Two entries
// can share a game_id (the Unseen Servant monster and spell), so a stored ref carries both and
// is read by the entry id first. An older ref has only a game_id; it stays as it is.
import { entryKey } from '@521studios/pfsrd2-display'

// The id to look a ref up by: its own, or a derived (templated, runed) ref's base's.
export const refGameId = (ref) => entryKey(ref) || entryKey(ref?.base) || ''

// x's ids alone, to store. from and to are key prefixes: 'effect_' is effect_entry_id and effect_game_id.
export function idsOf(x, { from = '', to = '' } = {}) {
  const out = {}
  for (const id of ['entry_id', 'game_id']) if (x?.[from + id]) out[to + id] = x[from + id]
  return out
}
export const baseIds = (ref) => idsOf(entryKey(ref) ? ref : ref?.base)

// Whether two refs are the same thing: the same entry at every place, by entry id or, where
// either side has none, by game_id; and the same in every other field. (party-treasure-web's rule)
export function sameRef(a, b) {
  const x = {}
  const y = {}
  return JSON.stringify(takeIds(a, x)) === JSON.stringify(takeIds(b, y)) && [...new Set([...Object.keys(x), ...Object.keys(y)])].every((at) => sameEntry(x[at], y[at]))
}
function sameEntry(a = {}, b = {}) {
  return a.entry && b.entry ? a.entry === b.entry : Boolean(a.game) && a.game === b.game
}

// A copy of a ref without its ids, which go into ids by place. json is left as it is.
function takeIds(v, ids, at = '') {
  if (Array.isArray(v)) return v.map((x, i) => takeIds(x, ids, `${at}/${i}`))
  if (!v || typeof v !== 'object') return v
  const rest = {}
  for (const [k, x] of Object.entries(v)) {
    const m = /^(|.*_)(entry|game)_id$/.exec(k)
    if (m && x) (ids[`${at}/${m[1]}`] ||= {})[m[2]] = x
    else if (!m) rest[k] = k === 'json' ? x : takeIds(x, ids, `${at}/${k}`)
  }
  return rest
}
