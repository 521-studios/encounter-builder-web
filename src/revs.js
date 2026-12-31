import { mergeSaves } from './mergeSaves.js'
import { same } from './mergeLate.js'

// 65f2k: every record the API answers carries `rev`, the version it is. stamp() also gives it
// itself as BASE, which every {...copy} a page edits takes along: so a page's copy always knows
// exactly what it started from, whatever the caches have read since.
export const BASE = Symbol('base')
// On an answer that took in someone else's changes: { sent, lost }, what the page sent and the
// changes of it that couldn't go in (see mergeSaves).
export const MERGED = Symbol('merged')

export function stamp(rec) {
  if (rec?.rev) rec[BASE] = rec
  return rec
}

// The newest answer to a save made from each base: the page's copy keeps its first BASE for as
// long as it's open, and its next save starts from its last.
const last = new WeakMap() // base -> { rec, sent }

// ponytail: a room from before `content` gets new row ids each time it's read, so if two people
// change one at once its rows can double. Its first save ends that.
// saveOver saves `input`, an edit of `from`, through put(body). If someone else has saved since,
// it puts both people's changes together and saves that. toInput makes a save body of an answer;
// fresh turns a refusal's `current` into the answer the page would read now.
export async function saveOver(from, input, { put, toInput, fresh = (current) => current }) {
  const base = from?.[BASE]
  if (!base) return stamp(await put(input)) // no sign-in, or an API without revs
  const chain = last.get(base) || { rec: base }
  last.set(base, chain)
  const sentBefore = chain.sent
  let was = chain.rec
  let body = input
  const lost = []
  let merged = false
  for (let tries = 1; ; tries++) {
    try {
      chain.sent = body
      const saved = stamp(await put({ ...body, rev: was.rev }))
      if (merged) saved[MERGED] = { sent: input, lost }
      chain.rec = saved
      last.set(saved, chain)
      return saved
    } catch (e) {
      if (e?.status !== 409 || !e.body?.current || tries === 4) throw e
      const now = await fresh(e.body.current)
      const mineAlready = sentBefore && same(toInput(now), sentBefore) // a save of ours whose answer never came
      if (!mineAlready) {
        const m = mergeSaves(toInput(was), body, toInput(now))
        body = m.value
        lost.push(...m.lost)
        merged = true
      }
      was = now
    }
  }
}
