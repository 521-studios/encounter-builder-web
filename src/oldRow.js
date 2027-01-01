// 94yz: a creature row saved before Monster Lab's editor was in Encounter Builder, as the
// record that editor opens: { name, base, steps, credits? }. Templates (or the Elite/Weak
// adjustment) become template steps, number tweaks become bonus steps, and an alignment
// becomes the Lab's alignment step on a legacy creature. Pronouns, the initiative note and
// any alignment the Lab can't hold stay Encounter Builder's, in `overrides`.
import { tag } from '@521studios/monster-lab/engine'
import { entryKey } from '@521studios/pfsrd2-display'
import { activeTweaks, fixedTarget, hasOverrides, overridesOf, templateMods } from './instanceOverrides.js'
import { fromMonsterLab } from './creatureHeader.js'
import { baseIds, idsOf, sameRef } from './ids.js'

const STAT_NAMES = { perception: 'Perception', ac: 'AC', fort: 'Fortitude', ref: 'Reflex', will: 'Will' }
const ALIGNMENT = '/stat_block/creature_type/alignment'
const ALIGNMENTS = {
  LG: 'Lawful Good', NG: 'Neutral Good', CG: 'Chaotic Good',
  LN: 'Lawful Neutral', N: 'Neutral', CN: 'Chaotic Neutral',
  LE: 'Lawful Evil', NE: 'Neutral Evil', CE: 'Chaotic Evil',
  none: '',
}

// The Lab's step ids: a ULID, when then chance.
const DIGITS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export function ulid() {
  const now = Date.now()
  const when = Array.from({ length: 10 }, (_, i) => DIGITS[Math.floor(now / 32 ** (9 - i)) % 32])
  return [...when, ...Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => DIGITS[b % 32])].join('')
}

// Versions are "1.0" in ids and paths, but the entry has the number 1.0, which JS reads as 1.
const versionOf = (entry) => {
  const v = entry?.schema_version
  return v == null ? null : Number.isInteger(v) ? `${v}.0` : String(v)
}

// base: the row's catalog entry. stack: MonsterView's applied templates
// [{ template: { entry_id, game_id, name }, creature, templateData }]. templates: the template list
// for the creature's edition (search rows). Returns { record, overrides }, or null for a
// creature with no catalog entry, which the Lab can't open. Throws when a template can't
// be named to the Lab or the entry hasn't loaded, so a row is never converted in part.
export function oldRowRecord({ monster, base, stack = [], templates = [] }) {
  const ref = monster.ref || {}
  const ids = baseIds(ref)
  if (!entryKey(ids)) return null
  if (!base) throw new Error('This creature hasn’t loaded')
  const lab = fromMonsterLab(ref)
  const mods = templateMods(ref)
  const step = (kind, params) => ({ id: ulid(), on: true, v: 1, kind, params })

  let name = base.name
  let steps = []
  const layers = [{ creature: base, origin: 'base' }] // the creature as each step's items are tagged
  if (lab) {
    // The Lab keeps a creature's own name as a last Mod, not as a step.
    const isName = (m) => m.kind === 'set' && m.params?.target === '/name'
    name = mods.find(isName)?.params.value || name
    steps = mods.filter((m) => !isName(m)).map((m) => ({ ...m, on: true }))
  } else if (mods.length) {
    if (stack.length !== mods.length || stack.some((s, i) => entryKey(s.template) !== entryKey(idsOf(mods[i], { from: 'template_' })))) throw new Error('The templates on this creature haven’t loaded')
    for (const { template, creature, templateData } of stack) {
      const s = templateStep(step, template, versionOf(templateData), templates)
      steps.push(s)
      layers.push({ creature, origin: s.id })
    }
  } else if (entryKey(ref) && ['elite', 'weak'].includes(monster.adjustment)) {
    const t = templates.find((x) => x.name.toLowerCase() === monster.adjustment && x.edition === base.edition)
    if (!t) throw new Error(`Couldn’t find the ${monster.adjustment} template`)
    steps.push(templateStep(step, t, null, templates))
  }

  const ov = overridesOf(ref)
  const rest = { pronouns: ov?.pronouns || '', alignment: ov?.alignment || '', initiative: ov?.initiative || '' }
  const shown = lab ? ref.json || base : layers.at(-1).creature
  const to = base.edition === 'legacy' ? alignmentNamed(rest.alignment) : undefined
  if (to !== undefined) {
    rest.alignment = ''
    const was = alignmentOf(shown)
    if (to !== was) steps.push(step('set', { target: ALIGNMENT, name: 'alignment', was: codeOf(was), now: codeOf(to), value: to }))
  }
  for (const { stat, delta } of activeTweaks(ov)) steps.push(step('bonus', { ...tweakTarget(stat, layers), amount: delta, on: 'value' }))

  // j9bbm: the authors' lines, which a replay from the base and steps would leave out of the licence.
  const credits = lab && ref.json?.lab_credits
  return {
    record: { name, base: { ...ids, game_id: base['game-id'] || ids.game_id, version: ref.base?.version || ref.version || versionOf(base) }, steps, ...(credits?.length ? { credits } : {}) },
    overrides: hasOverrides(rest) ? rest : null,
  }
}

function templateStep(step, template, loaded, templates) {
  const { name } = template
  const version = loaded || templates.find((t) => sameRef(idsOf(t), idsOf(template)))?.current_schema_version
  if (!version) throw new Error(`Couldn’t load the ${name} template`)
  return step('template', { ...idsOf(template), version: String(version), name })
}

// What a tweak changes. A skill is named by its lab_id in the first layer that has it, so
// one that a template added is found too. One nobody has gets the id it would have had:
// the Lab shows that step as waiting.
function tweakTarget(stat, layers) {
  const fixed = fixedTarget(stat)
  if (fixed) {
    const path = fixed.slice(2).split('.') // $.defense.ac.value
    return { target: `/stat_block/${path.join('/')}`, name: STAT_NAMES[path.at(-2)] }
  }
  const skill = (creature) => creature?.stat_block?.statistics?.skills?.findIndex((s) => s.name === stat) ?? -1
  const { creature, origin } = layers.find((l) => skill(l.creature) >= 0) || { creature: { stat_block: { statistics: { skills: [{ name: stat }] } } }, origin: 'base' }
  const { lab_id } = tag(creature, origin).stat_block.statistics.skills[skill(creature)]
  return { target: `/stat_block/statistics/skills/@${lab_id}/value`, name: stat }
}

// "CE", "chaotic evil" or "none" as the Lab writes it ('' for none), or undefined.
function alignmentNamed(text) {
  const t = text.trim().toLowerCase()
  const hit = Object.entries(ALIGNMENTS).find(([code, full]) => t && (t === code.toLowerCase() || t === full.toLowerCase()))
  return hit?.[1]
}
const codeOf = (full) => Object.keys(ALIGNMENTS).find((c) => ALIGNMENTS[c] === full) ?? full
export const alignmentOf = (creature) => (creature?.stat_block?.creature_type?.traits || []).filter((t) => t.classes?.includes('alignment')).map((t) => t.name).join(' ')
