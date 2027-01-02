import { notOpen } from '../access.js'
import { idProblem } from '../entryIds.js'

// g48j2: a save that failed, for the page it was made on. Nothing when the app is closed to them: the page's notice says that one (04mpl.6).
export const notSaved = (e) => (notOpen(e) ? null : `That wasn’t saved: ${errorMessage(e).replace(/\.$/, '')}.`)
// The server won't take what's on the page, and says what to put right.
export const saysWhy = (e) => [400, 413, 422].includes(e?.status)

// Prefer the API's specific error reason (ApiError carries the parsed
// body, e.g. { error: "monster[0]: ref must reference content..." }) over the
// generic "request failed: 400" message. Falls back for non-API errors.
// Auth 401/403s put an RFC 6750 code in `error` and the human text in
// `error_description` (public-api.md §2), so that wins when present.
export const NOT_OPEN = 'Encounter Builder isn’t open to this account.'
export function errorMessage(e) {
  if (notOpen(e)) return NOT_OPEN
  if (e?.status === 429) return 'Too many requests. Wait a minute, then try again.' // the Rules Reference's words
  const b = e && e.body
  if (/lab_record is over/.test(b?.error)) return 'that change makes the creature too big to save'
  if (b && typeof b === 'object' && (b.error_description || b.error)) return b.error_description || b.error
  return (e && e.message) || String(e)
}

// Why a row's `noun` with this id isn't there, in place of it. `what` goes before the error.
export const loadError = (e, gameId, noun, what = '') => (e?.status === 409 && idProblem(gameId, noun)?.whole) || `Could not load ${noun}: ${what}${errorMessage(e)}`
