// Per-instance creature overrides (hzg8): light changes a module's room callout makes
// to one creature, short of Monster Lab. Stored as the LAST entry of the monster
// ref's opaque `modifications` list, after any template layers:
//   { instance_overrides: { pronouns, alignment, initiative, tweaks:[{stat, delta}] } }
// The name is the line's existing nickname. Pronouns, alignment and initiative are
// shown as override lines (pfsrd2 creatures have no slot for them). Tweaks become an
// inline template applied after every real template via /templates/apply, so the stat
// block highlights them like any template change. Any value is accepted: we show,
// never block (a tweak naming a stat the creature lacks simply changes nothing).

const FIXED_TARGETS = {
  perception: '$.senses.perception.value',
  ac: '$.defense.ac.value',
  fort: '$.defense.saves.fort.value',
  fortitude: '$.defense.saves.fort.value',
  ref: '$.defense.saves.ref.value',
  reflex: '$.defense.saves.ref.value',
  will: '$.defense.saves.will.value',
}

export const OVERRIDES_TEMPLATE_NAME = 'Instance overrides'

export function emptyOverrides() {
  return { pronouns: '', alignment: '', initiative: '', tweaks: [] }
}

// The overrides stored on a monster ref, or null.
export function overridesOf(ref) {
  const m = (ref?.modifications || []).find((x) => x && x.instance_overrides)
  return m ? m.instance_overrides : null
}

// The ref's template layers (everything that isn't the overrides entry).
export function templateMods(ref) {
  return (ref?.modifications || []).filter((x) => x && !x.instance_overrides)
}

// Tweaks that would change something: a named stat and a non-zero whole delta.
export function activeTweaks(ov) {
  return (ov?.tweaks || [])
    .map((t) => ({ stat: String(t.stat || '').trim(), delta: Number.isFinite(Number(t.delta)) ? Math.trunc(Number(t.delta)) : 0 }))
    .filter((t) => t.stat && t.delta)
}

export function hasOverrides(ov) {
  if (!ov) return false
  return Boolean(
    String(ov.pronouns || '').trim() ||
      String(ov.alignment || '').trim() ||
      String(ov.initiative || '').trim() ||
      activeTweaks(ov).length,
  )
}

const quote = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
const signed = (n) => `${n > 0 ? '+' : ''}${n}`

export const fixedTarget = (stat) => (Object.hasOwn(FIXED_TARGETS, stat.toLowerCase()) ? FIXED_TARGETS[stat.toLowerCase()] : null)

function target(stat) {
  return fixedTarget(stat) || `$.statistics.skills[?(@.name=='${quote(stat)}')].value`
}

// The inline template for the tweaks, or null when there are none.
export function overridesTemplate(ov) {
  const tweaks = activeTweaks(ov)
  if (!tweaks.length) return null
  return {
    name: OVERRIDES_TEMPLATE_NAME,
    monster_template: {
      name: OVERRIDES_TEMPLATE_NAME,
      changes: tweaks.map((t) => ({
        text: `${t.stat} ${signed(t.delta)}`,
        change_category: 'instance_override',
        effects: [{ operation: 'adjustment', target: target(t.stat), value: t.delta }],
      })),
    },
  }
}

// Stable key for "did the tweaks change" (text-only edits need no server apply).
export function tweaksKey(ov) {
  return JSON.stringify(activeTweaks(ov))
}

// Indices into ov.tweaks whose named skill the creature doesn't have: the tweak is kept
// and applied (a no-op), and the panel says so instead of refusing it.
export function unmatchedTweaks(ov, creature) {
  const skills = new Set((creature?.stat_block?.statistics?.skills || []).map((s) => s?.name))
  return (ov?.tweaks || []).flatMap((t, i) => {
    const stat = String(t.stat || '').trim()
    return stat && !fixedTarget(stat) && !skills.has(stat) ? [i] : []
  })
}

// One line for read-only views (print sheet): "she/her · CE · Initiative Stealth +9".
export function overridesSummary(ov) {
  const f = (k) => String(ov?.[k] || '').trim()
  return [f('pronouns'), f('alignment'), f('initiative') && `Initiative ${f('initiative')}`].filter(Boolean).join(' · ')
}
