import { useEffect, useState } from 'react'
import { api } from './api/client.js'
import { errorMessage } from './api/errors.js'

// x7072: a module with each "Adapted from" row's own notice, which a list of modules leaves out.
// { module, ready, error, retry }.
export function useNotices(module) {
  const [got, setGot] = useState(null) // { for, rows } or { for, error }
  const [again, setAgain] = useState(0)
  const rows = module.adaptedFrom
  const needed = rows.length > 0 && !rows.some((r) => r.notice)
  useEffect(() => {
    if (!needed) return
    let alive = true
    setGot(null)
    api.module(module.moduleId).then((m) => alive && setGot({ for: rows, rows: m.adapted_from || [] }), (e) => alive && setGot({ for: rows, error: errorMessage(e) }))
    return () => {
      alive = false
    }
  }, [needed, rows, module.moduleId, again])
  const mine = got?.for === rows ? got : null
  return { module: mine?.rows ? { ...module, adaptedFrom: mine.rows } : module, ready: !needed || Boolean(mine?.rows), error: mine?.error, retry: () => setAgain((n) => n + 1) }
}
