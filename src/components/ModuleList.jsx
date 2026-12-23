import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext, runContext } from '../context.js'

// oxgu.2: the signed-in landing page. A module is what you write; a run is one
// group playing it. Nothing here needs a lets-roll game: linking one is a choice
// on the run (its settings page).
// gameId: lets-roll linked here with ?campaign=<game> and several runs share that
// game; list those first and let the GM pick.
export default function ModuleList({ onOpen, gameId = '' }) {
  const [data, setData] = useState(null) // { modules, runs } | null while loading
  const [error, setError] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const askRef = useRef(null) // "Which run?" takes focus, so a screen reader hears why the GM is here

  useEffect(() => {
    let alive = true
    Promise.all([api.modules(), api.runs()])
      .then(([modules, runs]) => alive && setData({ modules: modules || [], runs: runs || [] }))
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [])

  // Every action opens what it made; a failure stays on this page with its reason.
  const act = (fn) => async (...args) => {
    setBusy(true)
    setError(null)
    try {
      onOpen(await fn(...args))
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  const create = act(async () => moduleContext(await api.createModule(name.trim())))
  const runIt = act(async (m) => runContext(await api.createRun(m.id), m.name))

  const linked = gameId ? (data?.runs || []).filter((r) => String(r.lets_roll_game_id) === gameId) : []
  const asking = linked.length > 1
  useEffect(() => {
    if (asking) askRef.current?.focus()
  }, [asking])

  if (!data && !error) return <p>Loading your modules…</p>
  const { modules = [], runs = [] } = data || {}
  const moduleName = (id) => modules.find((m) => m.id === id)?.name || ''
  // Two runs of one module both default to its name; their start dates tell them apart.
  const shared = (r) => runs.filter((x) => x.name === r.name).length > 1
  const started = (r) => (r.created_at ? ` · started ${new Date(r.created_at).toLocaleDateString()}` : '')
  const runRow = (r) => (
    <li key={r.id}>
      <button className="campaign run" onClick={() => onOpen(runContext(r, moduleName(r.module_id), modules.find((m) => m.id === r.module_id)?.source))}>
        {r.name}
        <span className="muted run-meta">
          {r.name !== moduleName(r.module_id) && moduleName(r.module_id) ? ` · ${moduleName(r.module_id)}` : ''}
          {shared(r) || asking ? started(r) : ''}
          {r.lets_roll_game_id ? ' · in Let’s Roll' : ''}
        </span>
      </button>
    </li>
  )

  return (
    <section className="campaigns modules">
      {asking && (
        <>
          <div className="which-run">
            <h3 ref={askRef} tabIndex={-1}>Which run?</h3>
            <p className="muted">This Let’s Roll game is linked to {linked.length} of your runs.</p>
            <ul className="campaign-list">{linked.map(runRow)}</ul>
          </div>
        </>
      )}

      <div className="modules-col">
      <h3>Your modules</h3>
      <form
        className="new-module"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) create()
        }}
      >
        <input aria-label="new module name" placeholder="Name a new module" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="primary" disabled={busy || !name.trim()}>Create module</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {modules.length === 0 ? (
        <p className="empty">No modules yet. Name one above to start building encounters.</p>
      ) : (
        <ul className="campaign-list card-grid">
          {modules.map((m) => (
            <li key={m.id} className="module-row">
              <button className="campaign module" onClick={() => onOpen(moduleContext(m))}>{m.name}</button>
              <button type="button" onClick={() => runIt(m)} disabled={busy} aria-label={`Run ${m.name}`}>Run<span className="wide-only"> this module</span></button>
            </li>
          ))}
        </ul>
      )}
      </div>

      {runs.length > 0 && (
        <div className="runs-col">
          <h3>Your runs</h3>
          <ul className="campaign-list">{runs.map(runRow)}</ul>
        </div>
      )}
    </section>
  )
}
