import { same } from './mergeLate.js'

// 65f2k: two people changed one thing (521-architect docs/architecture/module-sharing.md §5).
// `was` is what my change started from, `mine` what I'm saving, `saved` what someone else saved
// since. All three are save bodies. Answers { value, lost }: both people's changes together, and
// the ones of mine that couldn't go in because they changed the same field: [{ path, mine, saved }].
//
// Rows go by id, so rows added, removed, moved or edited on either side all combine. An edited row
// beats a removed one, so nobody's text goes without a word. A list without ids is one field.
export function mergeSaves(was, mine, saved) {
  const lost = []
  return { value: merge(was, mine, saved, [], lost), lost }
}

function merge(was, mine, saved, path, lost) {
  if (same(mine, was) || same(mine, saved)) return saved
  if (same(saved, was)) return mine
  if ([mine, saved].every(isRows) && isRows(was ?? [])) return mergeRows(was ?? [], mine, saved, path, lost)
  // A ref is one item with its runes, and a type says what the rest of a row means: never half of each.
  const whole = ['ref', 'refs'].includes(path.at(-1)) || mine?.type !== saved?.type
  if (!whole && [was, mine, saved].every(isObject)) {
    const out = {}
    for (const k of new Set([...Object.keys(saved), ...Object.keys(mine)])) {
      const v = merge(was[k], mine[k], saved[k], [...path, k], lost)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  lost.push({ path, mine, saved })
  return saved
}

function mergeRows(was, mine, saved, path, lost) {
  const [w, m, s] = [was, mine, saved].map((rows) => new Map(rows.map((r) => [r.id, r])))
  const keep = (id) => {
    const [a, b, c] = [w.get(id), m.get(id), s.get(id)]
    if (b && c) return merge(a ?? {}, b, c, [...path, id], lost)
    const left = b ?? c // the other side removed it, or never had it
    return a && same(a, left) ? null : left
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

const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const isRows = (v) => Array.isArray(v) && v.every((r) => isObject(r) && r.id) && new Set(v.map((r) => r.id)).size === v.length
