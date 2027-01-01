import { mergeSaves, putAt } from './mergeSaves.js'
import { same } from './mergeLate.js'

// 65f2k: every record the API answers carries `rev`, the version it is. A page's copy of one
// also carries, as BASE, its line: { rec, sent, input, filled, failed }, the newest answer its own
// saves made, the body it answered, what the page had then, that with what the API had filled in,
// and the saves since whose answers never came. {...copy}
// takes the line along. So a save is always "what this page changed since its last", put on
// top of the newest version, whatever other copies and caches have read or saved since.
export const BASE = Symbol('base')
// On an answer with someone else's changes in it: { sent, filled, lost }, what the page sent, that
// with what the API had filled in, and the changes of it that couldn't go in (see mergeSaves).
export const MERGED = Symbol('merged')

// On an answer: the revs its save went over, so a copy read before it can be told from a newer one.
export const OVER = Symbol('over')

export function stamp(rec) {
  if (rec?.rev) rec[BASE] = { rec }
  return rec
}

// A copy to edit, with a line of its own: two pages' copies of one answer mustn't share one, or
// each would take the other's changes for its own undoing them.
export function fork(rec) {
  const line = rec?.[BASE]
  return !line || line.own ? rec : { ...rec, [BASE]: { own: true, rec: line.rec } }
}

// The line of a page that has just taken in `rec` and now reads as `input`.
export const lineFrom = (rec, input) => ({ own: true, rec: rec[BASE].rec, input })

// The API fills in what a row leaves out (a treasure row's state), which the page doesn't take in.
// That's no one's change: carry puts the page's changes, `was` to `now`, on `filled`, which is `was`
// with those in it. The page's change to a filled-in field wins, and a row it removed stays removed.
export function carry(was, now, filled) {
  const [had, has] = [was, now].map((b) => new Set((b.content || []).map((c) => c.id)))
  const content = filled.content?.filter((c) => has.has(c.id) || !had.has(c.id))
  const { value, lost } = mergeSaves(was, now, content ? { ...filled, content } : filled)
  return lost.reduce((out, c) => putAt(out, c.path, c.mine), value)
}

// saveOver saves `input`, an edit of `from`, through put(body), with whatever others have saved
// since. toInput makes a save body of an answer; fresh turns a refusal's `current` into the
// answer the page would read now. withIds fills in the entry ids that have come since a body was made
// (entryIds.js): on every side, or they'd read as someone's change.
export async function saveOver(from, input, { put, toInput, fresh = (current) => current, withIds = (body) => body }) {
  const base = from?.[BASE]
  if (!base) return stamp(await put(input)) // no sign-in, or an API without revs
  const line = base.own ? base : { rec: base.rec }
  const failed = line.failed || []
  const sides = () => {
    const answer = withIds(toInput(line.rec))
    const before = line.input ? withIds(line.input) : answer
    const was = mergeSaves(line.sent ? withIds(line.sent) : answer, line.filled ? withIds(line.filled) : before, answer).value
    return [was, carry(before, withIds(input), was)]
  }
  let now = line.rec
  // ponytail: grows by one body per failed save of new text while offline; keep a few if it ever shows
  if (!same(failed.at(-1), input)) line.failed = [...failed, input]
  const over = []
  for (let tries = 1; ; tries++) {
    over.push(now.rev)
    const [was, mine] = sides()
    const { value, lost } = mergeSaves(was, mine, withIds(toInput(now)), tries > 1 ? withIds(failed) : undefined)
    try {
      const saved = stamp(await put({ ...value, rev: now.rev }))
      Object.assign(line, { rec: saved, sent: value, input, filled: mine, failed: undefined })
      if (saved) saved[OVER] = over
      if (!same(value, mine)) saved[MERGED] = { sent: input, filled: mine, lost }
      return saved
    } catch (e) {
      if (e?.status !== 409 || !e.body?.current || tries === 4) throw e
      now = await fresh(e.body.current)
    }
  }
}
