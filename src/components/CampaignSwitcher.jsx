import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { moduleContext, runContext, isGuest, isReadOnly } from '../context.js'

// 6i52 (TEAM.md common patterns): the title bar under the brand band. The module or
// run NAME opens the switcher (✓ on the current one, the full list last); the Module /
// Run chip beside it opens the settings page. The no-sign-in builder has one local
// campaign and nothing to switch to, so its name opens the settings page instead.
// actions: app actions, on the right of the bar (TEAM.md).
export default function CampaignSwitcher({ campaign, anon = false, onOpen, onAll, onSettings, actions = null }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(null) // { modules, runs } | { error } | null while loading
  const ref = useRef(null) // the name and its list: a click or focus outside them closes it
  const trigger = useRef(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setList(null)
    Promise.all([api.modules(), api.runs()]).then(
      ([modules, runs]) => alive && setList({ modules: modules || [], runs: runs || [] }),
      () => alive && setList({ error: true }),
    )
    const close = (e) => {
      if (e.type === 'keydown') {
        if (e.key !== 'Escape') return
        setOpen(false)
        trigger.current?.focus() // the focused row unmounts with the list
      } else if (!ref.current?.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('focusin', close) // tabbing out of the list closes it
    document.addEventListener('keydown', close)
    return () => {
      alive = false
      document.removeEventListener('mousedown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const kind = campaign.kind === 'module' ? 'Module' : campaign.kind === 'run' ? 'Run' : null
  const pick = (id, make) => {
    setOpen(false)
    trigger.current?.focus()
    if (id !== campaign.id) onOpen(make())
  }
  const row = (id, name, sub, make) => {
    const here = id === campaign.id
    return (
      <li key={id}>
        <button type="button" className={here ? 'current' : ''} aria-current={here || undefined} onClick={() => pick(id, make)}>
          <span className="switch-check" aria-hidden="true">{here ? '✓' : ''}</span>
          <span className="switch-name">{name}</span>
          <span className="muted switch-sub">{sub}</span>
        </button>
      </li>
    )
  }
  const moduleName = (id) => list?.modules?.find((m) => m.id === id)?.name || ''
  const runSub = (r) => {
    const of = moduleName(r.module_id)
    return `Run${of && of !== r.name ? ` of ${of}` : ''}`
  }

  return (
    <div className="titlebar">
      <div className="switch-wrap" ref={ref}>
      <h2 className="titlebar-name">
        {anon ? (
          <button type="button" className="titlebar-switch" data-testid="campaign-settings" onClick={onSettings}>
            {campaign.name}
          </button>
        ) : (
          <button
            type="button"
            className="titlebar-switch"
            ref={trigger}
            data-testid="campaign-switcher"
            aria-expanded={open}
            aria-controls="switch-menu"
            aria-label={`${campaign.name}: switch module or run`}
            onClick={() => setOpen((o) => !o)}
          >
            {/* Design: a no-break space keeps the ▼ with the name's last word. */}
            {campaign.name}{'\u00a0'}<span aria-hidden="true">▼</span>
          </button>
        )}
      </h2>
      {open && <SwitchMenu list={list} row={row} moduleName={moduleName} runSub={runSub} onAll={() => (setOpen(false), onAll())} />}
      </div>
      {kind && (
        <button type="button" className="kind-chip" data-testid="campaign-settings" onClick={onSettings} aria-label={isReadOnly(campaign) ? 'About this module' : `${kind} settings`}>
          <span data-testid="campaign-kind">{kind}</span>
        </button>
      )}
      {campaign.kind === 'run' && campaign.moduleName && campaign.moduleName !== campaign.name && (
        <span className="muted titlebar-of">of {campaign.moduleName}</span>
      )}
      {isGuest(campaign) && <span className="muted titlebar-of" data-testid="shared-by">{campaign.via === 'open' ? 'Example by' : 'Shared by'} {campaign.ownerName || 'its owner'}{isReadOnly(campaign) ? ' · read only' : ' · you can change it'}</span>}
      {campaign.kind === 'run' && campaign.moduleSource && <span className="muted titlebar-of">Book: {campaign.moduleSource.name}</span>}
      {actions && <div className="titlebar-actions">{actions}</div>}
    </div>
  )
}

function SwitchMenu({ list, row, moduleName, runSub, onAll }) {
  const menu = useRef(null)
  // Design: with many modules the current run is below the fold; show where you are.
  useEffect(() => {
    menu.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' })
  }, [list])
  return (
    <div className="switch-menu" id="switch-menu" data-testid="switch-menu" ref={menu}>
      {!list && <p className="muted">Loading…</p>}
      {list?.error && <p className="error" role="alert">Couldn’t load your modules and runs.</p>}
      {list?.modules && (
        <ul>
          {list.modules.length > 0 && <li className="switch-group" aria-hidden="true">Modules</li>}
          {list.modules.map((m) => row(`module:${m.id}`, m.name, isGuest(m) ? `Shared by ${m.owner_name || 'its owner'}` : 'Module', () => moduleContext(m)))}
          {list.runs.length > 0 && <li className="switch-group" aria-hidden="true">Runs</li>}
          {list.runs.map((r) => row(`run:${r.id}`, r.name, runSub(r), () => runContext(r, moduleName(r.module_id), list.modules?.find((m) => m.id === r.module_id)?.source)))}
        </ul>
      )}
      <button type="button" className="switch-all" data-testid="switch-all" onClick={onAll}>
        All modules and runs
      </button>
    </div>
  )
}
