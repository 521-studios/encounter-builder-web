import { refGameId } from './ids.js'

// An edit that answers late (a rune or spell still being added, a Monster Lab pick) was made from
// a row as it was (`was`), and may land after the GM changed that row (cs7c). mergeLate puts
// what the edit changed (`was` to `next`) into the row as it is now, and nothing else. A field
// changed since stays as the GM left it.
export function mergeLate(was, next, now) {
  if (same(was, next)) return now
  if (isObject(was) && isObject(next) && isObject(now)) {
    const out = { ...now }
    for (const k of new Set([...Object.keys(was), ...Object.keys(next)])) {
      if (same(was[k], next[k])) continue
      // A ref is one item with its runes: taken whole or not at all.
      if (k !== 'ref') out[k] = mergeLate(was[k], next[k], now[k])
      else if (same(was.ref, now.ref)) out.ref = next.ref
    }
    return out
  }
  if (Array.isArray(was) && Array.isArray(now) && next?.length === was.length) {
    const at = findRows(was, now)
    const out = [...now]
    next.forEach((x, i) => {
      if (at[i] >= 0) out[at[i]] = mergeLate(was[i], x, now[at[i]])
    })
    return out
  }
  return same(was, now) ? next : now
}

// Where each old row is now, -1 when it's gone. Rows go by _key, but keys are new each time an
// encounter opens. Then it's the row that still reads the same, else
// the one in its old place, unless that is another old row or rows were removed.
function findRows(was, now) {
  const byKey = was.map((w) => now.findIndex((n) => w?._key && n?._key === w._key))
  if (byKey.some((j) => j >= 0)) return byKey
  const at = was.map(() => -1)
  was.forEach((w, i) => (at[i] = now.findIndex((n, j) => !at.includes(j) && same(w, n))))
  if (now.length < was.length) return at
  return at.map((j, i) => (j < 0 && !at.includes(i) ? i : j))
}

// i8je: where the creature of table row `was[i]` is among the rows `now`, -1 when it's gone. Its row
// can have been given another creature since, and one opened again has new keys.
export function findCreature(was, i, now) {
  const at = findRows(was, now)[i]
  const old = was[i]?.monster
  const m = now[at]?.monster
  if (!old || !m) return -1
  const sameRow = was[i]._key && was[i]._key === now[at]._key
  return (sameRow ? old._key === m._key : creatureOf(old) === creatureOf(m)) ? at : -1
}
const creatureOf = ({ ref }) => refGameId(ref) || ref?.json?.name

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const blank = (v) => v == null || v === ''

// Equal apart from _key; the API leaves out empty fields, so missing and '' are the same.
export function same(a, b) {
  if (a === b || (blank(a) && blank(b))) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => k === '_key' || same(a[k], b[k]))
}
