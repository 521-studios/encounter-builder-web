import { same } from './mergeLate.js'

// 65f2k: two people changed one thing (521-architect docs/architecture/module-sharing.md §5).
// `was` is what my change started from, `mine` what I'm saving, `saved` what's there now. `failed`
// lists saves of mine whose answer never came: where one is what's there now, that's no one else's.
// All are save bodies. Answers { value, lost }: both people's changes together, and the ones of
// mine that couldn't go in because they changed the same field: [{ path, mine, saved }].
//
// Rows go by id, so rows added, removed, moved or edited on either side all combine. An edited row
// beats a removed one, so nobody's text goes without a word. A list without ids is one field.
export function mergeSaves(was, mine, saved, failed = []) {
  const lost = []
  return { value: merge(was, mine, saved, failed, [], lost), lost }
}

// One thing each, taken whole: an item with its runes, a picture with its size, a creature's record,
// and (below) where a room is on the chapter map.
const WHOLE = ['ref', 'refs', 'map_image', 'map_region', 'lab_record']

function merge(was, mine, saved, failed, path, lost) {
  if (same(mine, saved)) return saved
  const tried = failed.filter((f) => !same(f, was))
  if (tried.some((f) => same(f, saved))) return mine
  if (!tried.length && same(mine, was)) return saved
  if (same(saved, was)) return mine
  if ([mine, saved].every(isRows) && isRows(was ?? [])) return mergeRows(was ?? [], mine, saved, failed, path, lost)
  // A row's type says what the rest of it means.
  if (!WHOLE.includes(path.at(-1)) && path.at(-2) !== 'map_positions' && mine?.type === saved?.type && [was, mine, saved].every(isObject)) {
    const out = {}
    for (const k of new Set([...Object.keys(saved), ...Object.keys(mine)])) {
      const v = merge(was[k], mine[k], saved[k], failed.map((f) => f?.[k]), [...path, k], lost)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (same(mine, was)) return saved
  lost.push({ path, mine, saved })
  return saved
}

function mergeRows(was, mine, saved, failed, path, lost) {
  const [w, m, s, ...fs] = [was, mine, saved, ...failed.filter(isRows)].map((rows) => new Map(rows.map((r) => [r.id, r])))
  const keep = (id) => {
    const [b, c] = [m.get(id), s.get(id)]
    const a = w.get(id)
    const tried = fs.map((f) => f.get(id)).filter(Boolean)
    if (b && c) return merge(a ?? tried[0] ?? {}, b, c, tried, [...path, id], lost)
    const left = b ?? c // the other side removed it, or never had it
    // tyqfx: a new row of mine, saved though its answer was lost, has what the API filled in too.
    return (a && same(a, left)) || (c && tried.some((r) => within(r, c))) ? null : left
  }
  // The order is theirs, unless only I moved rows. The other side's new rows go after the row they followed.
  const kept = (rows) => rows.map((r) => r.id).filter((id) => w.has(id) && m.has(id) && s.has(id)).join()
  const [first, second] = kept(saved) === kept(was) ? [mine, saved] : [saved, mine]
  const order = first.map((r) => r.id)
  second.forEach((r, i) => {
    if (!order.includes(r.id)) order.splice(i ? order.indexOf(second[i - 1].id) + 1 : 0, 0, r.id)
  })
  return order.map(keep).filter(Boolean)
}

// `b` is `a` as the API answers it: with these filled in, and no zero or "no" in it (but none
// moving isn't the same as not saying how many). Anything else
// it says more is someone's, who has edited it since.
const FILLED = { id: /./, line_id: /./, state: /^intact$/, sale_class: /./, adjustment: /^none$/ }
const within = (a, b) => same(a, b) || (!a && !b)
  || (isObject(a) && isObject(b) && Object.keys({ ...a, ...b }).every((k) => (a[k] == null && FILLED[k]?.test(b[k])) || (k === 'qty_moving' ? same(a[k], b[k]) : within(a[k], b[k]))))
  || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => within(x, b[i])))

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isRows = (v) => Array.isArray(v) && v.every((r) => isObject(r) && r.id) && new Set(v.map((r) => r.id)).size === v.length

// What a save body has at a change's path, and the body with something else there.
export const valueAt = (v, [k, ...rest]) => (k === undefined ? v : valueAt(Array.isArray(v) ? v.find((r) => r.id === k) : v?.[k], rest))
export function putAt(v, [k, ...rest], value) {
  if (k === undefined) return value
  if (Array.isArray(v)) return v.map((r) => (r.id === k ? putAt(r, rest, value) : r))
  return { ...v, [k]: putAt(v?.[k], rest, value) }
}
