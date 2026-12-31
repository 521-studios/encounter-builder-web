import { useState } from 'react'
import RemoveButton from './RemoveButton.jsx'
import SkillInput from './SkillInput.jsx'

// gql1.6 subsystems (521-architect, encounter-lifecycle-bridge.md "Subsystems"): a
// chase, victory points, influence, research... recorded as printed (thresholds
// stored as typed). EB never runs it: a run keeps a display-only tally, and what a
// threshold earns is a reward row with if_resolved.

export const SUBSYSTEM_KINDS = ['chase', 'victory points', 'influence', 'research', 'infiltration', 'reputation']
const DEGREES = [
  ['critical_success', 'Crit success'],
  ['success', 'Success'],
  ['failure', 'Failure'],
  ['critical_failure', 'Crit failure'],
]

const num = (v) => (v === '' ? '' : Number(v))
const set = (v) => v !== '' && v != null
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `\u2212${-n}` : '0')

// sortedThresholds orders thresholds for display; they're stored as typed.
export const sortedThresholds = (ts) => [...(ts || [])].sort((a, b) => (Number(a.points) || 0) - (Number(b.points) || 0))

// The shared suggestions for every subsystem's kind (one per page).
export const SubsystemKinds = () => (
  <datalist id="subsystem-kinds">
    {SUBSYSTEM_KINDS.map((k) => <option key={k} value={k} />)}
  </datalist>
)

export function SubsystemEditor({ subsystem = {}, disabled, onChange, onRemove }) {
  const s = subsystem
  const patch = (fields) => onChange({ ...s, ...fields })
  const obstacles = s.obstacles || []
  const thresholds = s.thresholds || []
  const setObs = (i, f) => patch({ obstacles: obstacles.map((o, j) => (j === i ? { ...o, ...f } : o)) })
  const setCheck = (i, j, f) => setObs(i, { checks: obstacles[i].checks.map((c, k) => (k === j ? { ...c, ...f } : c)) })
  const setTh = (i, f) => patch({ thresholds: thresholds.map((t, j) => (j === i ? { ...t, ...f } : t)) })
  return (
    <div className="content-table content-subsystem" data-testid="subsystem">
      {!disabled && <RemoveButton className="remove-x-abs" label="subsystem" onRemove={onRemove} />}
      <span className="content-item-label">Subsystem</span>
      <div className="line table-head">
        <label className="field grow">
          <span>Name</span>
          <input aria-label="subsystem name" placeholder="e.g. Chasing Phinick" value={s.name || ''} disabled={disabled} onChange={(e) => patch({ name: e.target.value })} />
        </label>
        <label className="field">
          <span>Kind</span>
          <input aria-label="subsystem kind" list="subsystem-kinds" placeholder="chase" value={s.kind || ''} disabled={disabled} onChange={(e) => patch({ kind: e.target.value })} />
        </label>
      </div>
      <label className="field">
        <span>Rules</span>
        <textarea rows={3} aria-label="subsystem rules" placeholder="How it works, as printed" value={s.text || ''} disabled={disabled} onChange={(e) => patch({ text: e.target.value })} />
      </label>
      <fieldset className="subsystem-degrees">
        <legend>Points per check</legend>
        {DEGREES.map(([k, label]) => (
          <label key={k} className="field">
            <span>{label}</span>
            <input type="number" aria-label={`${label} points`} value={s.degrees?.[k] ?? ''} disabled={disabled}
              onChange={(e) => { const d = { ...(s.degrees || {}) }; if (e.target.value === '') delete d[k]; else d[k] = Number(e.target.value); patch({ degrees: d }) }} />
          </label>
        ))}
      </fieldset>
      <strong>Obstacles</strong>
      <ol className="table-rows">
        {obstacles.map((o, i) => (
          <li key={i} className="table-row-edit">
            <div className="line subsystem-check">
              <label className="field grow">
                <span>Obstacle</span>
                <input aria-label={`obstacle ${i + 1} name`} placeholder="e.g. Crowded market" value={o.name || ''} disabled={disabled} onChange={(e) => setObs(i, { name: e.target.value })} />
              </label>
              <label className="field">
                <span>Points</span>
                <input type="number" aria-label={`obstacle ${i + 1} points`} value={o.points ?? ''} disabled={disabled} onChange={(e) => setObs(i, { points: num(e.target.value) })} />
              </label>
              {!disabled && <RemoveButton label={`obstacle ${i + 1}`} onRemove={() => patch({ obstacles: obstacles.filter((_, j) => j !== i) })} />}
            </div>
            <label className="field">
              <span>Text</span>
              <textarea rows={2} aria-label={`obstacle ${i + 1} text`} placeholder="What it is" value={o.text || ''} disabled={disabled} onChange={(e) => setObs(i, { text: e.target.value })} />
            </label>
            {(o.checks || []).map((c, j) => (
              <div className="line subsystem-check check-row" key={j}>
                <label className="field grow">
                  <span>Skill</span>
                  <SkillInput aria-label={`obstacle ${i + 1} check ${j + 1} skill`} placeholder="Skill" value={c.skill} disabled={disabled} onChange={(v) => setCheck(i, j, { skill: v })} />
                </label>
                <label className="field">
                  <span>DC</span>
                  <input type="number" className="check-dc" aria-label={`obstacle ${i + 1} check ${j + 1} DC`} value={c.dc ?? ''} disabled={disabled} onChange={(e) => setCheck(i, j, { dc: num(e.target.value) })} />
                </label>
                {!disabled && <RemoveButton label={`obstacle ${i + 1} check ${j + 1}`} onRemove={() => setObs(i, { checks: o.checks.filter((_, k) => k !== j) })} />}
              </div>
            ))}
            {!disabled && (
              <button type="button" className="link add-check" aria-label={`+ check on obstacle ${i + 1}`} onClick={() => setObs(i, { checks: [...(o.checks || []), { skill: '', dc: '' }] })}>
                + check
              </button>
            )}
          </li>
        ))}
      </ol>
      {!disabled && (
        <button type="button" className="link" onClick={() => patch({ obstacles: [...obstacles, { name: '', checks: [] }] })}>
          + obstacle
        </button>
      )}
      <strong>Thresholds</strong>
      <ol className="table-rows">
        {thresholds.map((t, i) => (
          <li key={i} className="table-row-edit">
            <div className="line">
              <label className="field">
                <span>At</span>
                <input type="number" aria-label={`threshold ${i + 1} points`} value={t.points ?? ''} disabled={disabled} onChange={(e) => setTh(i, { points: num(e.target.value) })} />
              </label>
              {!disabled && <RemoveButton label={`threshold ${i + 1}`} onRemove={() => patch({ thresholds: thresholds.filter((_, j) => j !== i) })} />}
            </div>
            <label className="field">
              <span>Outcome</span>
              <textarea rows={2} aria-label={`threshold ${i + 1} outcome`} placeholder="What happens" value={t.text || ''} disabled={disabled} onChange={(e) => setTh(i, { text: e.target.value })} />
            </label>
            {!set(t.points) && set(t.text?.trim()) && <p className="muted">No points set: it counts as 0.</p>}
          </li>
        ))}
      </ol>
      {!disabled && (
        <button type="button" className="link" onClick={() => patch({ thresholds: [...thresholds, { points: '', text: '' }] })}>
          + threshold
        </button>
      )}
      <p className="muted">To award XP or loot at a threshold, add a resolution (e.g. “Reached 6 VP”) and an XP or treasure row earned under it.</p>
    </div>
  )
}

// print: for the sheet, which has its own heading and no tally.
export function SubsystemCard({ subsystem = {}, points = 0, disabled, print, onPoints }) {
  const s = subsystem
  const [draft, setDraft] = useState(null) // what's typed until it's a whole number
  const degrees = DEGREES.filter(([k]) => s.degrees?.[k] != null)
  const type = (v) => {
    setDraft(v)
    if (/^-?\d+$/.test(v.trim())) onPoints(Number(v))
  }
  const step = (d) => {
    setDraft(null)
    onPoints(points + d)
  }
  return (
    <div className="content-table content-subsystem" data-testid="subsystem-card">
      {!print && (
        <div className="line table-head">
          <strong>{s.name || 'Unnamed subsystem'}</strong>
          {s.kind && <span className="muted">{s.kind}</span>}
        </div>
      )}
      {s.text && <p className="pre-line">{s.text}</p>}
      {degrees.length > 0 && <p className="muted">{degrees.map(([k, label]) => `${label} ${signed(s.degrees[k])}`).join(' · ')}</p>}
      {(s.obstacles || []).length > 0 && (
        <ul className="subsystem-obstacles">
          {s.obstacles.map((o, i) => (
            <li key={i}>
              <strong>{o.name || `Obstacle ${i + 1}`}</strong>
              {set(o.points) ? ` (${o.points} ${Math.abs(o.points) === 1 ? 'point' : 'points'})` : ''}
              {(o.checks || []).length > 0 && `: ${o.checks.map((c) => `${c.skill || 'Skill'}${Number(c.dc) > 0 ? ` DC ${c.dc}` : ''}`).join(' or ')}`}
              {o.text && <div className="muted pre-line">{o.text}</div>}
            </li>
          ))}
        </ul>
      )}
      {!print && (
        <div className="line subsystem-tally">
          <span>Points</span>
          {!disabled && <button type="button" aria-label="one point less" onClick={() => step(-1)}>−</button>}
          <input type="number" step="1" aria-label={`${s.name || 'subsystem'} points`} value={draft ?? points} disabled={disabled}
            onChange={(e) => type(e.target.value)} onBlur={() => setDraft(null)} />
          {!disabled && <button type="button" aria-label="one point more" onClick={() => step(1)}>+</button>}
          {draft != null && !/^-?\d+$/.test(draft.trim()) && <span className="muted" role="status">Whole numbers only; still {points}.</span>}
        </div>
      )}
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
              const at = Number(t.points) || 0
              const reached = !print && (at < 0 ? points <= at : points >= at) // a negative threshold (reputation's Hated) is reached going down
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
