import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'
import { creditLine } from '../licences.js'
import { isAdmin } from '../partyTreasure.js'
import { useLicences } from '../useLicences.js'
import { useNotices } from '../useNotices.js'
import { chapters as chaptersApi } from '../api/chapters.js'
import { settings as settingsApi } from '../api/settings.js'
import { BY_SA, paizoNames, storyLicence } from '../adapted.js'
import { LicencesText, NoticesState } from './Licences.jsx'
import { AdaptedBox } from './Adapted.jsx'

// r8kxw: the versions of the two texts below that the owner ticks: for a story under CC BY, and for one adapted from
// a CC BY-SA work (x7072). The API has them too (model.OpenTerms, ShareAlikeOpenTerms): change both, and the text,
// together. Devon accepted these words as they are.
export const OPEN_TERMS = '2026-12-31'
export const SHARE_ALIKE_TERMS = '2027-01-01-by-sa'

const KNOWN = ['ORC', 'OGL']
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean)

// The owner's part of a module's settings: open it to everyone as an example (admins only), change
// what it says, or close it.
export default function OpenModule({ module, onChange, onOpenCopy }) {
  const [admin, setAdmin] = useState(false)
  const [editing, setEditing] = useState(false)
  const [adapting, setAdapting] = useState(false) // what it's adapted from, over the box
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => {
    let alive = true
    isAdmin().then((yes) => alive && setAdmin(yes))
    return () => {
      alive = false
    }
  }, [])
  if (!admin && !module.open) return null

  const close = async () => {
    if (!window.confirm(`Close “${module.name}”? Nobody else can open it any more, except people you’ve invited. Copies stay, and people can keep using what was published, under its licences.`)) return
    setBusy(true)
    setError(null)
    try {
      onChange(moduleContext(await api.closeModule(module.moduleId)))
    } catch (e) {
      setError(errorMessage(e))
    }
    setBusy(false)
  }
  return (
    <section className="open-module" data-testid="open-module">
      <h3>Example adventure</h3>
      {module.open ? (
        <>
          <p>This module has been open to everyone since {new Date(module.open.at).toLocaleDateString()}. Anyone can read and copy it, and your changes show at once.</p>
          <p className="copy-actions">
            {admin && <button type="button" onClick={() => setEditing(true)}>Change its credits</button>}
            <button type="button" className="link danger" disabled={busy} onClick={close}>Close it to everyone</button>
          </p>
        </>
      ) : (
        <>
          <p className="muted">Open it to everyone, to read and to copy.</p>
          <p><button type="button" onClick={() => setEditing(true)}>Open to everyone…</button></p>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {editing && <OpenBox module={module} onClose={() => setEditing(false)} onOpenCopy={onOpenCopy} onSaved={(m) => onChange(moduleContext(m))} onAdapt={() => setAdapting(true)} />}
      {adapting && <AdaptedBox module={module} onClose={() => setAdapting(false)} onSaved={(m) => onChange(moduleContext(m))} />}
    </section>
  )
}

function OpenBox({ module: listed, onClose, onSaved, onOpenCopy, onAdapt }) {
  const full = useNotices(listed)
  const module = full.module
  const rows = module.adaptedFrom
  const licence = storyLicence(module)
  const [own, setOwn] = useState(listed.open ? 'no' : '') // "is this adapted?", asked while nothing's listed
  const [about, setAbout] = useState(null) // the module's own text and its chapters', to look for Paizo's names in
  const [unchecked, setUnchecked] = useState(false)
  const box = useRef(null)
  const first = useRef(null)
  const was = module.open
  const [holder, setHolder] = useState(was?.holder || '')
  const [publisher, setPublisher] = useState(was?.publisher || '')
  const [reserved, setReserved] = useState((was?.reserved || []).join('\n'))
  const [others, setOthers] = useState(() => module.othersWork.map((w) => ({ ...w, other: !KNOWN.includes(w.licence) })))
  const [agreedTo, setAgreedTo] = useState(was ? licence : '') // the licence whose text was ticked: the text changes with it
  const agreed = agreedTo === licence
  const [busy, setBusy] = useState('')
  const [error, setError] = useState(null)
  const found = useLicences(module.id)
  const oglPieces = found.ogl.map((p) => p.name)
  const { legacy } = found
  const unread = [...found.missing, ...found.none]
  useEffect(() => {
    let alive = true
    Promise.all([settingsApi.get(listed.id), chaptersApi.list(listed.id)]).then((all) => alive && setAbout(all), () => alive && setUnchecked(true))
    return () => {
      alive = false
    }
  }, [listed.id])
  useEffect(() => {
    box.current.showModal()
    first.current.focus() // not Close, which comes first
  }, [])

  const typed = { holder: holder.trim(), publisher: publisher.trim(), reserved: lines(reserved) }
  const names = paizoNames(module.name, reserved, found.rooms, about)
  const at = was?.at || new Date().toISOString()
  const setOther = (i, fields) => setOthers(others.map((w, j) => (j === i ? { ...w, ...fields } : w)))
  const add = useRef(null) // takes the focus when a row goes
  const start = useRef(JSON.stringify([holder, publisher, reserved, others]))
  const leave = () => JSON.stringify([holder, publisher, reserved, others]) === start.current || window.confirm('Close this box? What you’ve typed in it goes.')
  const act = (what, fn) => async (e) => {
    e?.preventDefault()
    setBusy(what)
    setError(null)
    try {
      await fn()
      box.current?.close()
    } catch (err) {
      setError(errorMessage(err))
      setBusy('')
    }
  }
  const save = act('save', async () => onSaved(await api.openModule(module.moduleId, { ...typed, others_work: others.map(({ other, ...w }) => w), licence, terms: licence === BY_SA ? SHARE_ALIKE_TERMS : OPEN_TERMS })))
  const copy = act('copy', async () => onOpenCopy(moduleContext(await api.copyModule(module.moduleId))))

  return (
    <dialog ref={box} className="challenge-dialog edition-dialog share-dialog open-dialog" aria-labelledby="open-title" onCancel={(e) => (busy || !leave()) && e.preventDefault()} onClose={onClose}>
      <div className="edition-dialog-bar">
        <h3 id="open-title">{was ? 'Credits of' : 'Open'} “{module.name}”{was ? '' : ' to everyone'}</h3>
        <button type="button" className="link" disabled={Boolean(busy)} onClick={() => leave() && box.current.close()}>Close</button>
      </div>
      {!was && (
        <>
          <p>Everyone can read all of it: your GM notes, the secrets, what’s behind each door. <strong>Your own players can find it too.</strong> Changes you make later show at once.</p>
          <p>Better to open a copy, and tidy that first. A copy has its own pictures, at new addresses.</p>
          <p><button type="button" disabled={Boolean(busy)} onClick={(e) => leave() && copy(e)}>{busy === 'copy' ? 'Copying…' : 'Make a copy to open'}</button></p>
          <p>Leave out text, maps and art from a published adventure, and anything whose terms don’t let us publish it. Check maps and pictures made with bought art or a map-making tool: their terms often let you use the finished map, but not let others reuse and sell it.</p>
        </>
      )}
      <form onSubmit={save}>
        {rows.length > 0 ? (
          <p data-testid="open-adapted">Adapted from {rows.map((r) => r.title).join(', ')}, so the story is published under {licence === BY_SA ? 'CC BY-SA 4.0, as the original’s licence requires' : 'CC BY 4.0'}. <button type="button" className="link" disabled={Boolean(busy)} onClick={onAdapt}>Change what it’s adapted from</button></p>
        ) : !was && (
          <fieldset className="others-work">
            <legend>Is this adapted from someone else’s adventure?</legend>
            {[['no', 'No'], ['yes', 'Yes']].map(([v, text]) => <label key={v} className="agree"><input type="radio" name="adapted" value={v} checked={own === v} required disabled={Boolean(busy)} onChange={() => setOwn(v)} /><span>{text}</span></label>)}
            {own === 'yes' && <p>Say what it’s adapted from first. <button type="button" disabled={Boolean(busy)} onClick={onAdapt}>Add what it’s adapted from</button></p>}
          </fieldset>
        )}
        <label className="field">
          <span>Who holds the copyright</span>
          <input ref={first} value={holder} maxLength={200} required disabled={Boolean(busy)} onChange={(e) => setHolder(e.target.value)} />
        </label>
        <label className="field">
          <span>Who publishes it (optional)</span>
          <input value={publisher} maxLength={200} disabled={Boolean(busy)} onChange={(e) => setPublisher(e.target.value)} />
        </label>
        <p data-testid="credit-line">{typed.holder ? <>Everyone will see: {creditLine({ ...typed, year: new Date(at).getUTCFullYear() })}</> : 'Everyone will see these names.'}</p>
        <label className="field">
          <span>The names that are your own: main characters, places and groups in the story, one on each line{rows.length > 0 && ' (optional, if they’re all the original’s)'}</span>
          <textarea rows={5} value={reserved} required={!rows.length} disabled={Boolean(busy)} onChange={(e) => setReserved(e.target.value)} />
        </label>

        <fieldset className="others-work">
          <legend>Other people’s work</legend>
          <p>The licences page finds the books and the Monster Lab creatures by itself. Add what it can’t find: books behind rules you typed into a room or creatures you made here, and maps, pictures or text by someone else.{licence === BY_SA && ' Beside a CC BY-SA story, a map, picture or text must be CC BY, CC BY-SA, CC0 or public domain, and used whole. If you changed it, it goes under “Adapted from”.'}</p>
          {others.map((w, i) => (
            <div key={i} className="others-row" role="group" aria-label={w.name || `Other people’s work, number ${i + 1}`}>
              <label className="field"><span>Name</span><input value={w.name} maxLength={200} required disabled={Boolean(busy)} onChange={(e) => setOther(i, { name: e.target.value })} /></label>
              <label className="field">
                <span>Licence</span>
                <select value={w.other ? 'other' : w.licence} disabled={Boolean(busy)} onChange={(e) => setOther(i, e.target.value === 'other' ? { other: true, licence: '' } : { other: false, licence: e.target.value })}>
                  <option value="ORC">ORC License</option>
                  <option value="OGL">Open Game License (OGL)</option>
                  <option value="other">Other terms</option>
                </select>
              </label>
              {w.other && <label className="field"><span>Its terms, such as “CC BY 4.0”</span><input value={w.licence} maxLength={200} required disabled={Boolean(busy)} onChange={(e) => setOther(i, { licence: e.target.value })} /></label>}
              <label className="field"><span>Credit line</span><textarea rows={2} value={w.credit} maxLength={2000} required disabled={Boolean(busy)} onChange={(e) => setOther(i, { credit: e.target.value })} /></label>
              <button type="button" className="link danger" aria-label={`Remove ${w.name || 'this one'}`} disabled={Boolean(busy)} onClick={() => { setOthers(others.filter((_, j) => j !== i)); add.current.focus() }}>Remove</button>
            </div>
          ))}
          <button type="button" ref={add} disabled={Boolean(busy)} onClick={() => setOthers([...others, { name: '', licence: 'ORC', credit: '' }])}>Add other people’s work</button>
        </fieldset>

        {found.error ? <p className="error" role="alert">We couldn’t read what’s in this module, so this box can’t check its licences: {found.error} <button type="button" className="link" onClick={found.retry}>Try again</button></p>
          : !found.ready && <p role="status" className="muted">Reading the licences of everything in this module…</p>}
        {unread.length > 0 && <p className="notice" data-testid="open-unread">We couldn’t read the licence of: {unread.join(', ')}. The licences page will say so.{found.missing.length > 0 && <> <button type="button" className="link" onClick={found.retry}>Try again</button></>}</p>}
        {(legacy.length > 0 || oglPieces.length > 0 || found.older.names.length > 0) && (
          <p className="notice" data-testid="open-legacy">
            {legacy.length > 0 && `Not all of this is remastered: ${legacy.join(', ')}. `}
            {oglPieces.length > 0 && `Under the OGL, not the ORC License: ${oglPieces.join(', ')}. `}
            {found.older.names.length > 0 && `Remastered, but with text from older books in it, under the OGL: ${found.older.names.join(', ')}. The licences page says which text. `}
            You can still open it.
          </p>
        )}
        {found.unlinked.length > 0 && <p className="notice" data-testid="open-unlinked">Made in a room, so not linked to a book: {found.unlinked.join(', ')}. If one comes from a book, add that book above.</p>}
        {names.length > 0 && <p className="notice" data-testid="open-paizo">These look like names from Paizo’s setting: {names.join(', ')}. Our licences can’t give those away, so take them out of what you wrote or drew. You can still open it.</p>}
        {unchecked && <p className="notice">We couldn’t read the module’s own text and chapters, so they weren’t checked for names from Paizo’s setting.</p>}
        <NoticesState full={full} />
        <details className="licences-preview">
          <summary>See the licences page</summary>
          <LicencesText module={{ ...module, open: { ...typed, holder: typed.holder || '…', at, licence }, othersWork: others }} found={found} />
        </details>

        <blockquote id="open-terms" className="open-terms">
          {licence === BY_SA ? <ShareAlikeTerms /> : <>
          <p>The story, characters, places, descriptions, maps and pictures in this module are published under Creative Commons Attribution 4.0 (CC BY 4.0). Anyone may copy them, change them, share them and sell them, as long as they credit me.</p>
          <p>The game rules, including creatures and hazards I made or changed, are under the ORC License (or the OGL where listed). Anyone may use those too, and sell what they make with them, under that licence&apos;s terms.</p>
          <p><strong>I can&apos;t take this back.</strong> If I close or delete the module, people can keep using what was published, under these licences.</p>
          <p>Everything here is mine to publish this way, except the work of others listed on the licences page. That stays under its own licence, and I&apos;ve checked that the list is complete.</p>
          <p>This also covers what&apos;s added while the module is open, by me or by anyone I let write in it. I have their agreement.</p>
          </>}
        </blockquote>
        {!was && (
          <label className="agree">
            <input type="checkbox" checked={agreed} required disabled={Boolean(busy)} onChange={(e) => setAgreedTo(e.target.checked ? licence : '')} aria-describedby="open-terms" />
            <span>I agree to this</span>
          </label>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="primary" disabled={Boolean(busy) || (!was && !found.ready) || !full.ready || !agreed || !typed.holder || (!rows.length && (!typed.reserved.length || own !== 'no'))}>{busy === 'save' ? 'Saving…' : was ? 'Save' : 'Open to everyone'}</button>
      </form>
    </dialog>
  )
}

// Devon accepted this word for word (2027-01-01): it can't change without asking again.
const ShareAlikeTerms = () => (
  <>
    <p>This module is adapted from the work listed under &quot;Adapted from&quot;. Its story, characters, places, descriptions, maps and pictures are published under Creative Commons Attribution-ShareAlike 4.0 (CC BY-SA 4.0), as the original&apos;s licence requires. Anyone may copy them, change them, share them and sell them, as long as they credit the original&apos;s authors and me, say what they changed, and share their version under the same licence.</p>
    <p>The game rules, including creatures and hazards I made or changed, are separate pieces under the ORC License (or the OGL where listed). Anyone may use those too, and sell what they make with them, under that licence&apos;s terms. I haven&apos;t copied rules text into the story, or the original&apos;s text into the rules.</p>
    <p><strong>I can&apos;t take this back.</strong> If I close or delete the module, people can keep using what was published, under these licences.</p>
    <p>I read the original&apos;s licence on the original itself, and it allows this. What I changed and added is mine to publish this way. Any other work by others is on the licences page, stays under its own licence, and I&apos;ve checked that the list is complete.</p>
    <p>This also covers what&apos;s added while the module is open, by me or by anyone I let write in it. I have their agreement.</p>
  </>
)
