import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext, runContext, isGuest, isReadOnly } from '../context.js'
import CopyModuleButton, { copyOf } from './CopyModuleButton.jsx'

// oxgu.2: the signed-in landing page. A module is what you write; a run is one
// group playing it. Nothing here needs a lets-roll game: linking one is a choice
// on the run (its settings page).
// gameId: lets-roll linked here with ?campaign=<game> and several runs share that
// game; list those first and let the GM pick.
export default function ModuleList({ onOpen, gameId = '' }) {
  const [data, setData] = useState(null) // { modules, runs, inTime } | null while loading
  const [examples, setExamples] = useState([]) // r8kxw: open to everyone
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const askRef = useRef(null) // "Which run?" takes focus, so a screen reader hears why the GM is here

  useEffect(() => {
    let alive = true
    // The page waits for the examples, which may go above everything else, but not for long. Ones that
    // come later go at the end, so nothing moves under a finger.
    let timer
    const shown = api.examples().then((ms) => alive && setExamples(ms || []), (e) => console.warn('example modules:', e)).then(() => true)
    const limit = new Promise((done) => { timer = setTimeout(done, 3000, false) })
    Promise.all([api.modules(), api.runs(), Promise.race([shown, limit])])
      .then(([modules, runs, inTime]) => alive && setData({ modules: modules || [], runs: runs || [], inTime }))
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])

  // Every action opens what it made; a failure stays on this page with its reason.
  const act = (fn, opts) => async (...args) => {
    setBusy(true)
    setError(null)
    try {
      onOpen(await fn(...args), opts)
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  const create = act(async () => moduleContext(await api.createModule('Untitled module')), { fresh: true })
  const runIt = act(async (m) => runContext(await api.createRun(m.id), m.name))

  const linked = gameId ? (data?.runs || []).filter((r) => String(r.lets_roll_game_id) === gameId) : []
  const asking = linked.length > 1
  useEffect(() => {
    if (asking) askRef.current?.focus()
  }, [asking])

  if (!data && !error) return <p>Loading your modules…</p>
  const { modules: all = [], runs = [] } = data || {}
  const modules = all.filter((m) => !isGuest(m))
  const theirs = all.filter(isGuest) // 65f2k: shared with this person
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

  const examplesFirst = data?.inTime && modules.length === 0
  const exampleList = examples.length > 0 && (
    <div className="shared-modules" data-testid="example-modules">
      <h3>Example adventures</h3>
      <p className="muted">Anyone can read these. Make your own copy to change it or run it.</p>
      <ul className="campaign-list card-grid">
        {examples.map((m) => (
          <li key={m.id} className="module-row">
            <button className="campaign module" onClick={() => onOpen(moduleContext(m))}>{m.name}</button>
            <span className="muted">By {m.open.holder}.{m.access === 'owner' ? ' This one is yours.' : copyOf(modules, m.id) ? ' You have a copy.' : ''}</span>
            {m.access !== 'owner' && <div className="copy-actions"><CopyModuleButton moduleId={m.id} name={m.name} have={copyOf(modules, m.id)} onOpen={onOpen} /></div>}
          </li>
        ))}
      </ul>
    </div>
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
      {examplesFirst && exampleList}
      <h3>Your modules</h3>
      <p>
        <button type="button" className="primary" disabled={busy} onClick={create}>Create module</button>
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {modules.length === 0 ? (
        <p className="empty">No modules yet. Create one to start building encounters.</p>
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
      {theirs.length > 0 && (
        <div className="shared-modules" data-testid="shared-modules">
          <h3>Shared with you</h3>
          <ul className="campaign-list card-grid">
            {theirs.map((m) => (
              <li key={m.id} className="module-row">
                <button className="campaign module" onClick={() => onOpen(moduleContext(m))}>{m.name}</button>
                <span className="muted">By {m.owner_name || 'its owner'}. You can {isReadOnly(m) ? 'read' : 'change'} it{copyOf(modules, m.id) ? ', and you have a copy' : ''}.</span>
                <div className="copy-actions"><CopyModuleButton moduleId={m.id} name={m.name} have={copyOf(modules, m.id)} onOpen={onOpen} /></div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data && !examplesFirst && exampleList}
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
