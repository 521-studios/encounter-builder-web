// g48j2: a save that failed, for the page it was made on.
export const notSaved = (e) => `That wasn’t saved: ${errorMessage(e).replace(/\.$/, '')}.`
// The server won't take what's on the page, and says what to put right.
export const saysWhy = (e) => [400, 413, 422].includes(e?.status)

// Prefer the API's specific error reason (ApiError carries the parsed
// body, e.g. { error: "monster[0]: ref must reference content..." }) over the
// generic "request failed: 400" message. Falls back for non-API errors.
// Auth 401/403s put an RFC 6750 code in `error` and the human text in
// `error_description` (public-api.md §2), so that wins when present.
export function errorMessage(e) {
  const b = e && e.body
  if (/lab_record is over/.test(b?.error)) return 'that change makes the creature too big to save'
  if (b && typeof b === 'object' && (b.error_description || b.error)) return b.error_description || b.error
  return (e && e.message) || String(e)
}
