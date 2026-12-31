import { mergeSaves } from './mergeSaves.js'
import { same } from './mergeLate.js'

// 65f2k: every record the API answers carries `rev`, the version it is. A page's copy of one
// also carries, as BASE, its line: { rec, input, failed }, the newest answer its own saves
// made, what the page had when that was sent, and the saves since whose answers never came. {...copy}
// takes the line along. So a save is always "what this page changed since its last", put on
// top of the newest version, whatever other copies and caches have read or saved since.
export const BASE = Symbol('base')
// On an answer that has more in it than the page sent: { sent, lost }, what the page sent and
// the changes of it that couldn't go in (see mergeSaves).
export const MERGED = Symbol('merged')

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

// saveOver saves `input`, an edit of `from`, through put(body), with whatever others have saved
// since. toInput makes a save body of an answer; fresh turns a refusal's `current` into the
// answer the page would read now.
// ponytail: a room from before `content` gets new row ids each time it's read, so if two people
// change one at once its rows can double. Its first save ends that.
export async function saveOver(from, input, { put, toInput, fresh = (current) => current }) {
  const base = from?.[BASE]
  if (!base) return stamp(await put(input)) // no sign-in, or an API without revs
  const line = base.own ? base : { rec: base.rec }
  const failed = line.failed || []
  const was = line.input ?? toInput(line.rec)
  let now = line.rec
  // ponytail: grows by one body per failed save of new text while offline; keep a few if it ever shows
  if (!same(failed.at(-1), input)) line.failed = [...failed, input]
  for (let tries = 1; ; tries++) {
    const { value, lost } = mergeSaves(was, input, toInput(now), tries > 1 ? failed : undefined)
    try {
      const saved = stamp(await put({ ...value, rev: now.rev }))
      Object.assign(line, { rec: saved, input, failed: undefined })
      if (!same(value, input)) saved[MERGED] = { sent: input, lost }
      return saved
    } catch (e) {
      if (e?.status !== 409 || !e.body?.current || tries === 4) throw e
      now = await fresh(e.body.current)
    }
  }
}
