import { useId } from 'react'
import { resolutionRows } from '../model.js'
import RemoveButton from './RemoveButton.jsx'

// n4ol alternative resolutions: an outcome row (fight, talk, flee, surrender).
// Its XP is an XP award row tagged "Earned if" this outcome.
export function ResolutionEditor({ resolution = {}, disabled, onChange, onRemove }) {
  const set = (fields) => onChange({ ...resolution, ...fields })
  return (
    <div className="content-resolution" data-testid="resolution">
      {!disabled && <RemoveButton className="remove-x-abs" label="resolution" onRemove={onRemove} />}
      <span className="content-item-label">Resolution</span>
      <input aria-label="resolution name" placeholder="e.g. Talked down, Defeated, Fled" value={resolution.name || ''} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
      <input aria-label="resolution note" placeholder="How it comes about (checks, DCs, when they yield)" value={resolution.note || ''} disabled={disabled} onChange={(e) => set({ note: e.target.value })} />
      <label className="check">
        <input type="checkbox" checked={!!resolution.replaces_combat_xp} disabled={disabled} onChange={(e) => set({ replaces_combat_xp: e.target.checked })} />
        Its awards replace the combat XP
      </label>
    </div>
  )
}

// ResolutionTicks is how the GM records how a run's encounter ended: tick any.
// None ticked = it was fought. Shown only when the encounter has outcome rows.
export function ResolutionTicks({ enc, disabled, onChange }) {
  const id = useId()
  const rows = resolutionRows(enc)
  if (!rows.length) return null
  const ticked = enc.resolutions || []
  const toggle = (rid, on) => onChange(on ? [...ticked, rid] : ticked.filter((x) => x !== rid))
  return (
    <fieldset className="resolution-ticks" data-testid="resolution-ticks" aria-describedby={`${id}-hint`}>
      <legend>How it ended</legend>
      {rows.map((c) => (
        <label key={c.id} className="check">
          <input type="checkbox" checked={ticked.includes(c.id)} disabled={disabled} onChange={(e) => toggle(c.id, e.target.checked)} />
          {c.resolution?.name || 'Unnamed resolution'}
        </label>
      ))}
      <p className="muted" id={`${id}-hint`}>None ticked: it was fought. Rewards earned only on an outcome count once it’s ticked.</p>
    </fieldset>
  )
}
