import RemoveButton from './RemoveButton.jsx'
import SkillInput from './SkillInput.jsx'

// gql1.6 subsystems (521-architect, encounter-lifecycle-bridge.md "Subsystems"): a
// chase, victory points, influence, research... recorded as printed. EB never runs
// it: a run keeps a display-only tally the GM moves, shown against the thresholds;
// what a threshold earns is a reward row with if_resolved.

export const SUBSYSTEM_KINDS = ['chase', 'victory points', 'influence', 'research', 'infiltration', 'reputation']
const DEGREES = [
  ['critical_success', 'Crit success'],
  ['success', 'Success'],
  ['failure', 'Failure'],
  ['critical_failure', 'Crit failure'],
]

const num = (v) => (v === '' ? '' : Number(v))
const signed = (n) => (n > 0 ? `+${n}` : String(n))

// sortedThresholds orders thresholds for display; they're stored as typed.
export const sortedThresholds = (ts) => [...(ts || [])].sort((a, b) => (Number(a.points) || 0) - (Number(b.points) || 0))

export function SubsystemEditor({ subsystem = {}, disabled, onChange, onRemove }) {
  const s = subsystem
  const set = (fields) => onChange({ ...s, ...fields })
  const obstacles = s.obstacles || []
  const thresholds = s.thresholds || []
  const setObs = (i, f) => set({ obstacles: obstacles.map((o, j) => (j === i ? { ...o, ...f } : o)) })
  const setTh = (i, f) => set({ thresholds: thresholds.map((t, j) => (j === i ? { ...t, ...f } : t)) })
  return (
    <div className="content-table content-subsystem" data-testid="subsystem">
      {!disabled && <RemoveButton className="remove-x-abs" label="subsystem" onRemove={onRemove} />}
      <span className="content-item-label">Subsystem</span>
      <div className="line table-head">
        <label className="field grow">
          <span>Name</span>
          <input aria-label="subsystem name" placeholder="e.g. Chasing Phinick" value={s.name || ''} disabled={disabled} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field">
          <span>Kind</span>
          <input aria-label="subsystem kind" list="subsystem-kinds" placeholder="chase" value={s.kind || ''} disabled={disabled} onChange={(e) => set({ kind: e.target.value })} />
          <datalist id="subsystem-kinds">
            {SUBSYSTEM_KINDS.map((k) => <option key={k} value={k} />)}
          </datalist>
        </label>
      </div>
      <textarea rows={3} aria-label="subsystem rules" placeholder="How it works, as printed" value={s.text || ''} disabled={disabled} onChange={(e) => set({ text: e.target.value })} />
      <fieldset className="subsystem-degrees">
        <legend>Points per check</legend>
        {DEGREES.map(([k, label]) => (
          <label key={k} className="field">
            <span>{label}</span>
            <input type="number" aria-label={`${label} points`} value={s.degrees?.[k] ?? ''} disabled={disabled}
              onChange={(e) => { const d = { ...(s.degrees || {}) }; if (e.target.value === '') delete d[k]; else d[k] = Number(e.target.value); set({ degrees: d }) }} />
          </label>
        ))}
      </fieldset>
      <strong>Obstacles</strong>
      <ol className="table-rows">
        {obstacles.map((o, i) => (
          <li key={i} className="table-row-edit">
            <div className="line">
              <input className="grow" aria-label={`obstacle ${i + 1} name`} placeholder="Obstacle" value={o.name || ''} disabled={disabled} onChange={(e) => setObs(i, { name: e.target.value })} />
              <label className="field">
                <span>Points</span>
                <input type="number" aria-label={`obstacle ${i + 1} points`} value={o.points ?? ''} disabled={disabled} onChange={(e) => setObs(i, { points: num(e.target.value) })} />
              </label>
              {!disabled && <RemoveButton label={`obstacle ${i + 1}`} onRemove={() => set({ obstacles: obstacles.filter((_, j) => j !== i) })} />}
            </div>
            <textarea rows={2} aria-label={`obstacle ${i + 1} text`} placeholder="What it is" value={o.text || ''} disabled={disabled} onChange={(e) => setObs(i, { text: e.target.value })} />
            {(o.checks || []).map((c, j) => (
              <div className="line" key={j}>
                <SkillInput aria-label={`obstacle ${i + 1} check ${j + 1} skill`} placeholder="Skill" value={c.skill} disabled={disabled}
                  onChange={(v) => setObs(i, { checks: o.checks.map((x, k) => (k === j ? { ...x, skill: v } : x)) })} />
                <input type="number" className="check-dc" aria-label={`obstacle ${i + 1} check ${j + 1} DC`} placeholder="DC" value={c.dc ?? ''} disabled={disabled}
                  onChange={(e) => setObs(i, { checks: o.checks.map((x, k) => (k === j ? { ...x, dc: num(e.target.value) } : x)) })} />
                {!disabled && <RemoveButton label={`check ${j + 1}`} onRemove={() => setObs(i, { checks: o.checks.filter((_, k) => k !== j) })} />}
              </div>
            ))}
            {!disabled && (
              <button type="button" className="link" onClick={() => setObs(i, { checks: [...(o.checks || []), { skill: '', dc: '' }] })}>
                + check
              </button>
            )}
          </li>
        ))}
      </ol>
      {!disabled && (
        <button type="button" className="link" onClick={() => set({ obstacles: [...obstacles, { name: '', checks: [] }] })}>
          + obstacle
        </button>
      )}
      <strong>Thresholds</strong>
      <ol className="table-rows">
        {thresholds.map((t, i) => (
          <li key={i} className="line">
            <label className="field">
              <span>At</span>
              <input type="number" aria-label={`threshold ${i + 1} points`} value={t.points ?? ''} disabled={disabled} onChange={(e) => setTh(i, { points: num(e.target.value) })} />
            </label>
            <input className="grow" aria-label={`threshold ${i + 1} outcome`} placeholder="What happens" value={t.text || ''} disabled={disabled} onChange={(e) => setTh(i, { text: e.target.value })} />
            {!disabled && <RemoveButton label={`threshold ${i + 1}`} onRemove={() => set({ thresholds: thresholds.filter((_, j) => j !== i) })} />}
          </li>
        ))}
      </ol>
      {!disabled && (
        <button type="button" className="link" onClick={() => set({ thresholds: [...thresholds, { points: '', text: '' }] })}>
          + threshold
        </button>
      )}
      <p className="muted">To award XP or loot at a threshold, add a resolution (e.g. “Reached 6 VP”) and an XP or treasure row earned under it.</p>
    </div>
  )
}

export function SubsystemCard({ subsystem = {}, points = 0, disabled, onPoints }) {
  const s = subsystem
  const degrees = DEGREES.filter(([k]) => s.degrees?.[k] != null)
  return (
    <div className="content-table content-subsystem" data-testid="subsystem-card">
      <div className="line table-head">
        <strong>{s.name || 'Unnamed subsystem'}</strong>
        {s.kind && <span className="muted">{s.kind}</span>}
      </div>
      {s.text && <p>{s.text}</p>}
      {degrees.length > 0 && (
        <p className="muted">{degrees.map(([k, label]) => `${label} ${signed(s.degrees[k])}`).join(' · ')}</p>
      )}
      {(s.obstacles || []).length > 0 && (
        <ul className="subsystem-obstacles">
          {s.obstacles.map((o, i) => (
            <li key={i}>
              <strong>{o.name || `Obstacle ${i + 1}`}</strong>
              {o.points ? ` (${o.points} points)` : ''}
              {(o.checks || []).length > 0 && `: ${o.checks.map((c) => `${c.skill || 'Skill'}${c.dc ? ` DC ${c.dc}` : ''}`).join(' or ')}`}
              {o.text && <div className="muted">{o.text}</div>}
            </li>
          ))}
        </ul>
      )}
      <div className="line subsystem-tally">
        <span>Points</span>
        {!disabled && <button type="button" aria-label="one point less" onClick={() => onPoints(points - 1)}>−</button>}
        <input type="number" aria-label={`${s.name || 'subsystem'} points`} value={points} disabled={disabled} onChange={(e) => onPoints(Number(e.target.value) || 0)} />
        {!disabled && <button type="button" aria-label="one point more" onClick={() => onPoints(points + 1)}>+</button>}
      </div>
      {(s.thresholds || []).length > 0 && (
        <table className="rolltable">
          <thead>
            <tr>
              <th scope="col">At</th>
              <th scope="col">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {sortedThresholds(s.thresholds).map((t, i) => {
              const reached = points >= (Number(t.points) || 0)
              return (
                <tr key={i} className={reached ? 'rolled' : undefined}>
                  <td className="nowrap">{t.points}</td>
                  <td>{t.text}{reached ? ' (reached)' : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
