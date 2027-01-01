import { useEffect, useRef, useState } from 'react'
import { pfsrd2 } from './api/pfsrd2.js'

// 039w7: a big module names hundreds of entries, and the rules API runs one copy of itself for each
// request in flight. So every useEntries on the page shares one queue, and this many go at a time.
export const AT_ONCE = 16
const jobs = new Map() // gameId -> its job, waiting or sent: whoever else wants it shares it
let waiting = []
let sent = 0

// The newest asked go first: a room just opened doesn't wait for its module's totals.
function ask(ids) {
  const mine = ids.map((id) => {
    if (!jobs.has(id)) {
      const job = { id, users: 0 }
      job.answer = new Promise((ok, no) => Object.assign(job, { ok, no }))
      jobs.set(id, job)
    }
    const job = jobs.get(id)
    job.users++
    return job
  })
  const first = new Set(mine.filter((job) => !job.sent))
  waiting = [...first, ...waiting.filter((job) => !first.has(job))]
  queueMicrotask(send) // once everything drawn together has asked, or the first to ask would take every place
  return mine
}

function send() {
  while (sent < AT_ONCE && waiting.length) {
    const job = waiting.shift()
    if (!job.users) {
      jobs.delete(job.id) // they left before its turn
      continue
    }
    sent++
    job.sent = true
    pfsrd2.entryFull(job.id).then(job.ok, job.no).finally(() => {
      jobs.delete(job.id)
      sent--
      send()
    })
  }
}

// useEntries fetches + caches pfsrd2 full entries for a set of game_ids and
// returns entryOf(gameId), a loading flag, a failed-fetch count, and a retry.
// A game_id referenced by several encounters (a rollup) or reused across renders
// is fetched once; failed fetches are tracked separately and retried on demand.
export function useEntries(ids) {
  const cache = useRef({}) // gameId -> entry (successful fetches only)
  const failed = useRef(new Set()) // gameIds whose fetch errored (kept out of cache)
  const [, setTick] = useState(0) // bump to re-render when fetches land
  const [retry, setRetry] = useState(0) // bump to re-attempt failed fetches

  const idsKey = ids.slice().sort().join(',')
  const loading = ids.some((g) => !(g in cache.current) && !failed.current.has(g))

  useEffect(() => {
    let alive = true
    const missing = [...new Set(ids)].filter((g) => !(g in cache.current) && !failed.current.has(g))
    if (!missing.length) {
      if (loading) setTick((n) => n + 1) // the last ones landed between this render and now
      return
    }
    const mine = ask(missing)
    Promise.all(
      mine.map((job) =>
        // Kept as each lands, so a change to ids on the way asks only for the rest.
        job.answer.then((e) => {
          cache.current[job.id] = e
        }, (err) => {
          // Keep an observability breadcrumb — otherwise every failure (a real
          // outage vs. an expected stale-ref 404) collapses to a bare count.
          console.warn(`pfsrd2 entry fetch failed for ${job.id}:`, err)
          failed.current.add(job.id)
        }),
      ),
    ).then(() => alive && setTick((n) => n + 1))
    return () => {
      alive = false
      for (const job of mine) job.users--
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, retry])

  return {
    entryOf: (g) => cache.current[g] || null,
    failedOf: (g) => failed.current.has(g), // this id's fetch errored (not merely loading)
    loading,
    failedCount: ids.filter((g) => failed.current.has(g)).length,
    onRetry: () => {
      failed.current.clear()
      setRetry((n) => n + 1)
    },
  }
}
