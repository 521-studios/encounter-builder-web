import { customBlock, customField, setCustomField, customBlockEmpty } from '../model.js'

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
export default function CustomBlockEditor({ kind, json, disabled, onChange, children }) {
  const val = (f) => customField(json, kind, f) ?? ''
  const set = (f, v) => onChange(setCustomField(json, kind, f, v))
  const num = (f) => (e) => set(f, e.target.value === '' ? undefined : Number(e.target.value))
  const noun = kind === 'monster' ? 'creature' : kind
  return (
    <div className="custom-block">
      <fieldset className="custom-block-fields" disabled={disabled}>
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
      </fieldset>
      {customBlockEmpty(json, kind) ? <p className="muted">No details yet</p> : children}
    </div>
  )
}
