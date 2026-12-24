import RemoveButton from './RemoveButton.jsx'
import SkillInput from './SkillInput.jsx'
import { emptyOverrides } from '../instanceOverrides.js'

// The per-instance overrides panel (hzg8) under a monster's template picker. Every
// edit persists at once (no Save). The name lives in the card's existing name field;
// this panel holds what has no other home: pronouns, alignment, an initiative note
// ("Stealth +9") and stat tweaks ({stat, delta}), which MonsterView applies as the
// last template layer so the stat block highlights them. Nothing is validated: a
// tweak naming a stat the creature lacks is shown as changing nothing, not refused.
// tweaks=false (a Monster Lab creature, h1hn.36): identity fields only.
export default function InstanceOverrides({ overrides, unmatched = [], tweaks = true, onChange }) {
  const stored = overrides || {}
  const ov = { ...emptyOverrides(), ...stored, tweaks: Array.isArray(stored.tweaks) ? stored.tweaks : [] }
  const set = (fields) => onChange({ ...ov, ...fields })
  const setTweak = (i, fields) => set({ tweaks: ov.tweaks.map((t, j) => (j === i ? { ...t, ...fields } : t)) })

  return (
    <fieldset className="instance-overrides">
      <legend>Overrides</legend>
      <div className="instance-overrides-fields">
        <input aria-label="pronouns" placeholder="pronouns" value={ov.pronouns} onChange={(e) => set({ pronouns: e.target.value })} />
        <input aria-label="alignment" placeholder="alignment" value={ov.alignment} onChange={(e) => set({ alignment: e.target.value })} />
        <input
          aria-label="initiative"
          placeholder="initiative, e.g. Stealth +9"
          value={ov.initiative}
          onChange={(e) => set({ initiative: e.target.value })}
        />
      </div>
      {tweaks && ov.tweaks.map((t, i) => (
        <div className="tweak" key={i}>
          <SkillInput aria-label={`tweak ${i + 1} stat`} placeholder="stat (skill, Perception, AC, Fort…)" value={t.stat} onChange={(v) => setTweak(i, { stat: v })} />
          <input
            type="number"
            aria-label={`tweak ${i + 1} amount`}
            className="tweak-delta"
            value={t.delta ?? ''}
            onChange={(e) => setTweak(i, { delta: e.target.value === '' ? '' : Number(e.target.value) })}
          />
          {unmatched.includes(i) && <span className="muted">not on this creature, changes nothing</span>}
          <RemoveButton label={`tweak ${i + 1}`} onRemove={() => set({ tweaks: ov.tweaks.filter((_, j) => j !== i) })} />
        </div>
      ))}
      {tweaks && (
        <button type="button" className="add-tweak" onClick={() => set({ tweaks: [...ov.tweaks, { stat: '', delta: '' }] })}>
          + tweak
        </button>
      )}
    </fieldset>
  )
}
