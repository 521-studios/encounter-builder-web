import RemoveButton from './RemoveButton.jsx'
import { OBJECT_STATS } from '../model.js'

// 28se: a stated interactive object with mini-stats (the Mudlicker throne: AC 10,
// Hardness 2, HP 3, collapses when broken). Recorded only; no XP.
export function ObjectEditor({ object = {}, disabled, onChange, onRemove }) {
  const set = (fields) => onChange({ ...object, ...fields })
  return (
    <div className="content-object" data-testid="object">
      {!disabled && <RemoveButton className="remove-x-abs" label="object" onRemove={onRemove} />}
      <span className="content-item-label">Object</span>
      <input aria-label="object name" placeholder="e.g. Throne, portcullis, strongbox" value={object.name || ''} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
      <div className="object-stats">
        {OBJECT_STATS.map(([k, label, long]) => (
          <label key={k} title={long}>
            {label}
            <input type="number" min="0" aria-label={`object ${long}`} value={object[k] ?? ''} disabled={disabled} onChange={(e) => set({ [k]: e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)) })} />
          </label>
        ))}
      </div>
      <textarea aria-label="object text" placeholder="What it is, and what breaking it does" value={object.text || ''} disabled={disabled} onChange={(e) => set({ text: e.target.value })} />
    </div>
  )
}
