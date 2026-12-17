import RemoveButton from './RemoveButton.jsx'
import { groupEncountersByChapter } from '../chapters.js'

// gql1.10 clues (521-architect, encounter-lifecycle-bridge.md "Clues"): a clue row in
// the scene where it's found. `after` names encounters that must happen first (soft,
// never blocks; the clue's own scene is ignored). A run ticks the ones found.

// trigger is a clue's how-it's-found line: "Perception DC 18 · needs E24 first".
export function clueTrigger(clue, siblings, selfId) {
  const parts = []
  if (clue?.check?.skill) parts.push(`${clue.check.skill}${clue.check.dc ? ` DC ${clue.check.dc}` : ''}`)
  const after = (clue?.after || []).filter((id) => id !== selfId)
  if (after.length) parts.push(`needs ${after.map((id) => siblings?.find((s) => s.id === id)?.name || 'a deleted encounter').join(', ')} first`)
  return parts.join(' · ')
}

// ClueEditor authors a clue in a module.
export function ClueEditor({ clue = {}, siblings = [], chapters = [], chapterId, selfId, disabled, onChange, onRemove }) {
  const set = (fields) => onChange({ ...clue, ...fields })
  const check = clue.check || {}
  const setCheck = (fields) => {
    const next = { ...check, ...fields }
    set({ check: next.skill || next.dc ? next : undefined })
  }
  const after = (clue.after || []).filter((id) => id !== selfId)
  const others = siblings.filter((s) => s.id !== selfId && !after.includes(s.id))
  // The whole module, by chapter in book order then room order, the clue's own chapter first.
  const groups = groupEncountersByChapter(chapters, others).filter((g) => g.encounters.length)
  groups.sort((a, b) => (b.chapter?.id === chapterId) - (a.chapter?.id === chapterId))
  return (
    <div className="content-clue" data-testid="clue">
      {!disabled && <RemoveButton className="remove-x-abs" label="clue" onRemove={onRemove} />}
      <span className="content-item-label">Clue</span>
      <input aria-label="clue name" placeholder="e.g. Ralso's journal" value={clue.name || ''} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
      <textarea aria-label="clue text" placeholder="What it reveals, and where it leads" value={clue.text || ''} disabled={disabled} onChange={(e) => set({ text: e.target.value })} />
      <div className="line clue-check">
        <span>Found by</span>
        <input aria-label="clue check skill" placeholder="skill (optional)" value={check.skill || ''} disabled={disabled} onChange={(e) => setCheck({ skill: e.target.value })} />
        <span>DC</span>
        <input aria-label="clue check DC" type="number" value={check.dc || ''} disabled={disabled} onChange={(e) => setCheck({ dc: Number(e.target.value) || 0 })} />
      </div>
      <div className="row-variants" role="group" aria-label="clue needs first">
        <span className="muted">Needs first:</span>
        {!after.length && <span className="muted">none</span>}
        {after.map((id) => (
          <button key={id} type="button" className="chip" aria-pressed="true" disabled={disabled} onClick={() => set({ after: after.filter((x) => x !== id) })}>
            {siblings.find((s) => s.id === id)?.name || 'Deleted encounter'} ✕
          </button>
        ))}
        {!disabled && others.length > 0 && (
          <select aria-label="add an encounter this clue needs first" value="" onChange={(e) => e.target.value && set({ after: [...after, e.target.value] })}>
            <option value="">+ encounter…</option>
            {groups.map((g) => (
              <optgroup key={g.chapter?.id || 'unsorted'} label={g.chapter?.name || 'Unsorted'}>
                {g.encounters.map((s) => <option key={s.id} value={s.id}>{s.name || 'Untitled encounter'}</option>)}
              </optgroup>
            ))}
          </select>
        )}
      </div>
    </div>
  )
}

// ClueCard is a clue at the table: name, trigger, text and a Found tick.
export function ClueCard({ clue = {}, siblings, selfId, found, disabled, onFound }) {
  const trigger = clueTrigger(clue, siblings, selfId)
  return (
    <div className="content-clue" data-testid="clue-card">
      <label className="check">
        <input type="checkbox" checked={!!found} disabled={disabled} onChange={(e) => onFound(e.target.checked)} />
        <span><strong>Clue: {clue.name || 'Unnamed clue'}</strong>{found ? ' (found)' : ''}</span>
      </label>
      {trigger && <p className="muted" data-testid="clue-trigger">{trigger}</p>}
      {clue.text && <p>{clue.text}</p>}
    </div>
  )
}

// ClueRollup is the run's "clues found" across its encounters; nothing shows until a
// module has clue rows (opt-in).
export function ClueRollup({ encounters }) {
  const scenes = (encounters || []).map((e) => ({ e, clues: (e.content || []).filter((c) => c.type === 'clue') })).filter((s) => s.clues.length)
  if (!scenes.length) return null
  const total = scenes.reduce((n, s) => n + s.clues.length, 0)
  const found = scenes.reduce((n, s) => n + s.clues.filter((c) => s.e.found?.includes(c.id)).length, 0)
  return (
    <section className="clue-rollup" data-testid="clue-rollup">
      <h3>Clues found: {found} of {total}</h3>
      <ul>
        {scenes.map(({ e, clues }) => (
          <li key={e.id}>
            {e.name || 'Untitled encounter'}:{' '}
            {clues.map((c, i) => (
              <span key={c.id}>
                {i ? ', ' : ''}
                {e.found?.includes(c.id) ? '✓ ' : '○ '}
                {c.clue?.name || 'Unnamed clue'}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  )
}
