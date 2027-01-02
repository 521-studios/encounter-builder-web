import { useState } from 'react'
import Facts from './Facts.jsx'
import { customBlock, customField, setCustomField, customBlockEmpty, creatureText, parsePastedBlock, setCreatureText } from '../model.js'

// The add slot's way out of the search: a fresh custom block of this kind.
export function WriteOwn({ kind, onPick }) {
  return (
    <button type="button" className="link write-own" onClick={() => onPick({ json: customBlock(kind) })}>
      or write your own
    </button>
  )
}

// gql1.7 PR 2: the fields of a GM-written stat block (kind: monster | hazard |
// affliction). Every change goes straight to onChange (the encounter autosaves); none
// is required (show, don't block). Said, not offered, when disabled. `children` is the
// rendered block, shown under the fields, or "No details yet" while it's empty.
// busy: the block is about to be replaced, so it can't be changed. fields: false leaves only the block. note: said under the paste link once there's a name or level.
// A creature's text is either its box or drawn, never both. children may be a function of whether the box is open on it.
export default function CustomBlockEditor({ kind, json, disabled, busy, fields = true, note, onChange, children }) {
  const val = (f) => customField(json, kind, f) ?? ''
  const set = (f, v) => onChange(setCustomField(json, kind, f, v))
  const num = (f) => (e) => set(f, e.target.value === '' ? undefined : Number(e.target.value))
  const text = kind === 'monster' ? creatureText(json) : ''
  const [writing, setWriting] = useState(false) // since "Edit text" or the first letter, until Done
  const [swapped, setSwapped] = useState(false) // just now, by its button: what takes that button's place takes the focus
  const swap = (to) => (setWriting(to), setSwapped(true))
  const settled = () => setSwapped(false)
  const box = kind === 'monster' && fields && !disabled && (writing || !text)
  const noun = kind === 'monster' ? 'creature' : kind
  return (
    <div className="custom-block">
      {disabled && (
        <Facts rows={[
          ['Name', val('name')], ['Level', String(val('level'))], ['HP', kind === 'monster' && String(val('hp'))],
          ['Complexity', kind === 'hazard' && val('complexity')], ['Type', kind === 'affliction' && (val('affliction_type') === 'curse' ? 'Curse' : 'Disease')],
        ]} />
      )}
      {fields && !disabled && <fieldset className="custom-block-fields" disabled={busy}>
        <label>
          Name <input aria-label={`custom ${noun} name`} value={val('name')} onChange={(e) => set('name', e.target.value)} />
        </label>
        <label>
          Level <input type="number" aria-label={`custom ${noun} level`} value={val('level')} onChange={num('level')} />
        </label>
        {kind === 'monster' && (
          <label>
            HP <input type="number" min="1" step="1" aria-label="custom creature HP" value={val('hp')} onChange={num('hp')} />
          </label>
        )}
        {kind === 'hazard' && (
          <label>
            Complexity{' '}
            <select aria-label="custom hazard complexity" value={val('complexity')} onChange={(e) => set('complexity', e.target.value || undefined)}>
              <option value="">—</option>
              <option value="Simple">Simple</option>
              <option value="Complex">Complex</option>
            </select>
          </label>
        )}
        {kind === 'affliction' && (
          <label>
            Type{' '}
            <select aria-label="custom affliction type" value={val('affliction_type')} onChange={(e) => set('affliction_type', e.target.value)}>
              <option value="disease">Disease</option>
              <option value="curse">Curse</option>
            </select>
          </label>
        )}
        {box && (
          <label className="custom-block-text">
            Text
            <textarea
              className="description-input"
              aria-label="custom creature text"
              value={text}
              autoFocus={swapped}
              onBlur={settled}
              placeholder="Abilities, attacks, description… (markdown)"
              onChange={(e) => (setWriting(true), onChange(setCreatureText(json, e.target.value)))}
            />
          </label>
        )}
      </fieldset>}
      {kind === 'monster' && fields && !disabled && !busy && text && (
        <div className="text-block-actions">
          {box ? (
            <button key="done" type="button" className="link" onClick={() => swap(false)}>Done</button>
          ) : (
            <button key="edit" type="button" className="link" autoFocus={swapped} onBlur={settled} onClick={() => swap(true)}>Edit text</button>
          )}
        </div>
      )}
      {fields && !disabled && !busy && <PasteBlock kind={kind} noun={noun} onPaste={(pasted) => (setWriting(false), onChange(pasted))} />}
      {fields && !customBlockEmpty(json, kind) && note}
      {customBlockEmpty(json, kind) && !text ? <p className="muted">No details yet</p> : typeof children === 'function' ? children(Boolean(box && text)) : children}
    </div>
  )
}

// gql1.7 PR 3: replace the block with a pasted pfsrd2 one. It takes effect as soon as
// the text is a stat block (no apply button: the encounter autosaves); until then it
// says what's missing.
function PasteBlock({ kind, noun, onPaste }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(null)
  const [replaced, setReplaced] = useState(null) // the pasted block's name, said once it lands
  if (!open)
    return (
      <>
        {replaced && (
          <p className="muted" role="status">
            Replaced with the pasted {replaced}.
          </p>
        )}
        <button type="button" className="link" onClick={() => (setOpen(true), setReplaced(null))}>
          paste a stat block (JSON)
        </button>
      </>
    )
  const paste = (text) => {
    if (!text.trim()) return setError(null)
    const r = parsePastedBlock(text, kind)
    if (r.error) return setError(r.error)
    onPaste(r.json)
    setReplaced(r.json.name.trim())
    setOpen(false)
    setError(null)
  }
  return (
    <div className="paste-block">
      <textarea
        aria-label={`${noun} stat block JSON`}
        rows={6}
        autoFocus
        placeholder="Paste the JSON here. It replaces the fields above."
        onChange={(e) => paste(e.target.value)}
      />
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="link" onClick={() => (setOpen(false), setError(null))}>
        cancel
      </button>
    </div>
  )
}
