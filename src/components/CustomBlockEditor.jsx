import { useState } from 'react'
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
// is required (show, don't block). Read-only when disabled. `children` is the
// rendered block, shown under the fields, or "No details yet" while it's empty.
// busy: the block is about to be replaced, so it can't be changed. fields: false leaves only the block. note: said under the paste link once there's a name or level.
export default function CustomBlockEditor({ kind, json, disabled, busy, fields = true, note, onChange, children }) {
  const val = (f) => customField(json, kind, f) ?? ''
  const set = (f, v) => onChange(setCustomField(json, kind, f, v))
  const num = (f) => (e) => set(f, e.target.value === '' ? undefined : Number(e.target.value))
  const text = kind === 'monster' ? creatureText(json) : ''
  const noun = kind === 'monster' ? 'creature' : kind
  return (
    <div className="custom-block">
      {fields && <fieldset className="custom-block-fields" disabled={disabled || busy}>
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
        {kind === 'monster' && !disabled && ( // read-only, the drawn text is enough
          <label className="custom-block-text">
            Text
            <textarea
              className="description-input"
              aria-label="custom creature text"
              value={text}
              placeholder="Abilities, attacks, description… (markdown)"
              onChange={(e) => onChange(setCreatureText(json, e.target.value))}
            />
          </label>
        )}
      </fieldset>}
      {fields && !disabled && !busy && <PasteBlock kind={kind} noun={noun} onPaste={onChange} />}
      {fields && !customBlockEmpty(json, kind) && note}
      {customBlockEmpty(json, kind) && !text ? <p className="muted">No details yet</p> : children}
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
