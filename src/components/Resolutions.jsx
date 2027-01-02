import { useId } from 'react'
import WikiMarkdown from './WikiMarkdown.jsx'
import { outcomeOptions, ticks, tickOutcome } from '../model.js'
import RemoveButton from './RemoveButton.jsx'

// n4ol alternative resolutions: an outcome row (fight, talk, flee, surrender).
// Its XP is an XP award row tagged "Earned if" this outcome.
export function ResolutionEditor({ resolution = {}, onChange, onRemove }) {
  const set = (fields) => onChange({ ...resolution, ...fields })
  return (
    <div className="content-resolution" data-testid="resolution">
      <RemoveButton className="remove-x-abs" label="resolution" onRemove={onRemove} />
      <span className="content-item-label">Resolution</span>
      <input aria-label="resolution name" placeholder="e.g. Talked down, Fled (the fight is built in)" value={resolution.name || ''} onChange={(e) => set({ name: e.target.value })} />
      <input aria-label="resolution note" placeholder="How it comes about (checks, DCs, when they yield)" value={resolution.note || ''} onChange={(e) => set({ note: e.target.value })} />
      <label className="check">
        <input type="checkbox" checked={!!resolution.replaces_combat_xp} onChange={(e) => set({ replaces_combat_xp: e.target.checked })} />
        Its awards replace the combat XP
      </label>
    </div>
  )
}

// ResolutionTicks is how the GM records how a run's encounter ended. Fought is
// built in and ticked by default; each outcome shows its note beside the tick, and
// the line below says what the ticks earn. Shown only when the encounter has rows.
export function ResolutionTicks({ enc, xp = 0, totalXp = 0, onChange, siblings, onOpenEncounter }) {
  const id = useId()
  const options = outcomeOptions(enc)
  if (!options.length) return null
  const on = ticks(enc)
  const names = options.filter((o) => on.includes(o.id)).map((o) => o.name).join(' and ')
  const replaced = options.some((o) => o.replaces && on.includes(o.id))
  return (
    <fieldset className="resolution-ticks" data-testid="resolution-ticks" aria-describedby={`${id}-state`}>
      <legend>How it ended</legend>
      {options.map((o) => (
        <label key={o.id} className="check">
          <input type="checkbox" checked={on.includes(o.id)} onChange={(e) => onChange(tickOutcome(enc, o.id, e.target.checked))} />
          <span>
            {o.name}
            {o.note && <span className="muted">: <WikiMarkdown block={false} text={o.note} encounters={siblings} onOpenEncounter={onOpenEncounter} /></span>}
          </span>
        </label>
      ))}
      <p id={`${id}-state`} data-testid="resolution-state">
        {names}: {totalXp} XP{replaced ? ` instead of the fight’s ${xp}` : ''}.
      </p>
    </fieldset>
  )
}
