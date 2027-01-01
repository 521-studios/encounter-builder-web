import { Fragment, useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'
import { BY_SA, ORIGINALS, isFree, licenceName, moduleAddress, noticeOf, sentence, storyUrl } from '../adapted.js'
import { creditLine } from '../licences.js'
import { useLicences } from '../useLicences.js'

// x7072: what a module is adapted from. The wording is section 12's of module-sharing.md.

const link = (url, text) => (url ? <a href={url} target="_blank" rel="noreferrer">{text}</a> : text)
const bare = (url) => url.replace(/^https?:\/\//, '').replace(/\/$/, '')
const joined = (parts) => parts.map((p, i) => <Fragment key={i}>{i > 0 && (i === parts.length - 1 ? ' and ' : ', ')}{p}</Fragment>)

export const StoryLicence = ({ licence }) => link(storyUrl(licence), licenceName(licence))
const Work = ({ row }) => <><cite>{row.title}</cite> by {row.authors}</>
const Source = ({ row }) => row.source_url && <> ({link(row.source_url, bare(row.source_url))})</>
const Under = ({ row }) => link(row.licence_url, licenceName(row.licence))
const under = (row) => (row.licence === 'public-domain' ? 'in' : 'under')

// "The Mill is adapted from Old Mill by Ann (example.org), under CC BY-SA 3.0. New map."
export function AdaptedLines({ name, rows, notices = false }) {
  return rows.map((row) => (
    <div key={row.id} className="adapted-line">
      <p><cite>{name}</cite> is adapted from <Work row={row} /><Source row={row} />, {under(row)} <Under row={row} />. {sentence(row.changes)}</p>
      {notices && row.notice && <blockquote className="adapted-notice">{row.notice}</blockquote>}
    </div>
  ))
}

// lineage: see lineageOf. anyOgl, published: whether the module holds entries under the OGL, and any of Paizo's.
export function ShortNotice({ lineage, anyOgl, published }) {
  const about = noticeOf(lineage)
  if (!about) return null
  return (
    <p className="adapted-line" data-testid="short-notice">
      Game mechanics are licensed under the ORC License{anyOgl ? ', except those listed below as Open Game Content, which are under the Open Game License 1.0a' : ''}. The art and setting text, adapted
      from {joined(about.rows.map((row) => <Work key={row.id} row={row} />))} with additions by {joined(about.holders)}, are Reserved Material under the ORC License and are separately licensed
      under <StoryLicence licence={about.licence} />.{published && <> Paizo material is used under the Community Use Policy and is not covered by {anyOgl ? 'any of these licenses' : 'either license'}.</>}
    </p>
  )
}

// On the module's front page: the short notice, or what it's adapted from if none of it is published.
export function FrontNotice({ module }) {
  return noticeOf(module) ? <PublishedNotice module={module} /> : module.access !== 'owner' && <AdaptedLines name={module.name} rows={module.adaptedFrom} />
}
function PublishedNotice({ module }) {
  const { ready, error, missing, anyOgl, published } = useLicences(module.id)
  if (error) return <p className="error" role="alert">Couldn’t read the module’s licences: {error}</p>
  if (!ready) return <p role="status" className="muted">Reading the licences of everything in this module…</p>
  return (
    <>
      <ShortNotice lineage={module} anyOgl={anyOgl || module.othersWork.some((w) => w.licence === 'OGL')} published={published} />
      {missing.length > 0 && <p className="muted">We couldn’t read the licence of everything here. “Licences and credits” says which.</p>}
    </>
  )
}

// At the foot of a printed room. lineage: null if the module couldn't be read.
export function PrintCredit({ name, lineage }) {
  if (!lineage) return <footer className="print-credit" data-testid="print-credit">We couldn’t read this module’s licences and credits.</footer>
  const { moduleId, open, credits, adaptedFrom } = lineage
  if (!open && !credits.length && !adaptedFrom.length) return null
  const story = (licence) => <>{link(storyUrl(licence), licenceName(licence))} ({bare(storyUrl(licence))})</>
  const page = (id) => id && <> Licences and credits: {link(moduleAddress(id), bare(moduleAddress(id)))}</>
  return (
    <footer className="print-credit" data-testid="print-credit">
      {adaptedFrom.map((row) => (
        <p key={row.id}><cite>{name}</cite>, adapted from <Work row={row} /><Source row={row} />, <Under row={row} />{row.licence_url && ` (${bare(row.licence_url)})`}. Changed.</p>
      ))}
      {open && <p><cite>{name}</cite>. {creditLine({ ...open, year: new Date(open.at).getUTCFullYear() })} Story and pictures {story(open.licence)}.{page(moduleId)}</p>}
      {credits.map((c, i) => <p key={i}>Based on <cite>{c.module}</cite>. {creditLine(c)} Story and pictures {story(c.licence)}. This copy may have been changed.{page(c.module_id)}</p>)}
    </footer>
  )
}

// The owner's part of a module's settings.
export default function AdaptedFrom({ module, onChange }) {
  const [editing, setEditing] = useState(false)
  const rows = module.adaptedFrom || []
  return (
    <section className="open-module" data-testid="adapted-from">
      <h3>Adapted from</h3>
      {rows.length > 0 ? <AdaptedLines name={module.name} rows={rows} /> : <p className="muted">If this is adapted from someone else’s adventure, credit it here. Everyone who can read the module sees it.</p>}
      <p><button type="button" onClick={() => setEditing(true)}>{rows.length > 0 ? 'Change what it’s adapted from' : 'Add what it’s adapted from'}</button></p>
      {editing && <AdaptedBox module={module} onClose={() => setEditing(false)} onSaved={(m) => onChange(moduleContext(m))} />}
    </section>
  )
}

const blank = () => ({ id: crypto.randomUUID(), title: '', authors: '', source_url: '', licence: '', notice: '', changes: '' })
const listOf = (m) => JSON.stringify(m.adapted_from || [])

export function AdaptedBox({ module, onClose, onSaved }) {
  const box = useRef(null)
  const add = useRef(null) // takes the focus when a row goes
  const [was, setWas] = useState(null) // the module as saved: a list of modules leaves out the notices
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const load = () => {
    setError(null)
    api.module(module.moduleId).then((m) => {
      setWas(m)
      setRows(m.adapted_from?.length ? m.adapted_from : [blank()])
    }, (e) => setError(errorMessage(e)))
  }
  useEffect(() => {
    box.current.showModal()
    load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (i, fields) => setRows(rows.map((r, j) => (j === i ? { ...r, ...fields } : r)))
  const typed = (r) => Object.entries(r).some(([k, v]) => k !== 'id' && v)
  const kept = rows.filter(typed) // one left empty isn't a work
  const leave = () => !was || JSON.stringify(kept) === listOf(was) || window.confirm('Close this box? What you’ve typed in it goes.')
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const put = (rev) => api.setAdaptedFrom(module.moduleId, { rev, adapted_from: kept })
    try {
      let saved
      try {
        saved = await put(was.rev)
      } catch (err) {
        const now = err?.status === 409 && err.body?.current
        if (!now) throw err
        if (listOf(now) !== listOf(was)) throw new Error('This list was changed somewhere else since you opened it. Copy what you typed, then close this box and open it again.')
        saved = await put(now.rev) // only its name or book changed
      }
      onSaved(saved)
      box.current?.close()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }
  const open = was?.open
  const before = new Set((was?.adapted_from || []).map((r) => r.id))
  return (
    <dialog ref={box} className="challenge-dialog edition-dialog share-dialog open-dialog" aria-labelledby="adapted-title" onCancel={(e) => (busy || !leave()) && e.preventDefault()} onClose={onClose}>
      <div className="edition-dialog-bar">
        <h3 id="adapted-title">What “{module.name}” is adapted from</h3>
        <button type="button" className="link" disabled={busy} onClick={() => leave() && box.current.close()}>Close</button>
      </div>
      {!was && (error ? <p className="error" role="alert">{error} <button type="button" className="link" onClick={load}>Try again</button></p> : <p role="status">Loading…</p>)}
      {was && (
        <form onSubmit={save}>
          <p>Read the licence on the original itself, not on a website that lists it. Leave out any map or picture in it that’s by someone else on other terms.</p>
          {open && <p className="notice">This module is open to everyone, so you can add and correct these, but not remove one or change its licence. Closing it doesn’t take back what was your own and is already published{open.licence === BY_SA ? '' : ', and CC BY never covered the other author’s work'}.</p>}
          {rows.map((r, i) => r.locked ? (
            <div key={r.id} className="others-row" role="group" aria-label={r.title}>
              <AdaptedLines name={module.name} rows={[r]} notices />
              <p className="muted">This came with the module yours was copied from, so it can’t be changed or removed.</p>
            </div>
          ) : (
            <div key={r.id} className="others-row" role="group" aria-label={r.title || `Work number ${i + 1}`}>
              <label className="field"><span>Its title</span><input value={r.title} maxLength={200} required={typed(r)} disabled={busy} onChange={(e) => set(i, { title: e.target.value })} /></label>
              <label className="field"><span>Its authors, as they ask to be named, with map, art and editing credits</span><textarea rows={2} value={r.authors} maxLength={2000} required={typed(r)} disabled={busy} onChange={(e) => set(i, { authors: e.target.value })} /></label>
              <label className="field"><span>Where you found it: a web address (optional)</span><input type="url" value={r.source_url || ''} maxLength={2000} placeholder="https://" disabled={busy} onChange={(e) => set(i, { source_url: e.target.value })} /></label>
              <label className="field">
                <span>Its licence</span>
                <select value={r.licence} required={typed(r)} disabled={busy || Boolean(open && before.has(r.id))} onChange={(e) => set(i, { licence: e.target.value, licence_url: '' })}>
                  <option value="">Choose…</option>
                  {Object.entries(ORIGINALS).map(([v, text]) => <option key={v} value={v}>{text}</option>)}
                </select>
                <span className="muted">Anything else can’t be adapted here, such as one with NC or ND in its name.</span>
              </label>
              <label className="field"><span>Its own copyright and licence lines, word for word{isFree(r.licence) ? ' (optional)' : ''}</span><textarea rows={3} value={r.notice || ''} maxLength={5000} required={typed(r) && !isFree(r.licence)} disabled={busy} onChange={(e) => set(i, { notice: e.target.value })} /></label>
              <label className="field"><span>What you changed, such as “Rewritten for Pathfinder, second edition. New map of the cellar.”</span><textarea rows={2} value={r.changes} maxLength={2000} required={typed(r)} disabled={busy} onChange={(e) => set(i, { changes: e.target.value })} /></label>
              {!(open && before.has(r.id)) && <button type="button" className="link danger" aria-label={`Remove ${r.title || 'this one'}`} disabled={busy} onClick={() => { setRows(rows.filter((_, j) => j !== i)); add.current.focus() }}>Remove</button>}
            </div>
          ))}
          <button type="button" ref={add} disabled={busy || rows.length >= 20} onClick={() => setRows([...rows, blank()])}>Add another work</button>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </form>
      )}
    </dialog>
  )
}
