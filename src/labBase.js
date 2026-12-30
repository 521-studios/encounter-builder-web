// 6rxs.5: which creatures Monster Lab's editor can open. A published one always; a homebrew one
// ({ json }, content-ref.md "Fully custom blocks") once it has a whole stat block, which the Lab says.
import { apply } from '@521studios/monster-lab/engine'
import { missingNumbers } from '@521studios/monster-lab/whole'
import { refGameId } from './ids.js'
import { customBlock, customField, isCustomRef } from './model.js'
import { alignmentOf, ulid } from './oldRow.js'

// The API keeps 96 KB of lab_record, which holds the creature as it started; the rest is for the changes.
const MAX_BASE = 90 * 1024

// Why the editor can't open on a homebrew row: { missing: ['AC', 'saves'] } or { tooBig: true }.
// null when it can. One with a record always can, or its changes could never be taken off.
export function labGap(monster) {
  const json = monster.ref?.json
  if (!isCustomRef(monster.ref) || monster.lab_record) return null
  const missing = [...(String(json.name ?? '').trim() ? [] : ['name']), ...missingNumbers(json)]
  if (missing.length) return { missing }
  return new Blob([JSON.stringify(json)]).size > MAX_BASE ? { tooBig: true } : null
}

export const opensInLab = (monster) => Boolean(refGameId(monster.ref) || isCustomRef(monster.ref)) && !labGap(monster)

// 6rxs.6: a row with only a name, level and HP can start from one of GM Core's road maps, as a creature
// built from scratch (base null). One with anything else in its block can't: a road map would drop it.
const places = (v, at = '') => (v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => places(x, `${at}/${k}`)) : [at])
const TYPED = new Set([...places(customBlock('monster')), '/stat_block/creature_type/level', '/stat_block/defense/hitpoints/0/hp'])
export const onlyTyped = (json) => places(json).every((p) => TYPED.has(p))

// The book's tables go from level -1 to 24.
export const roadMapLevel = (json) => {
  const level = customField(json, 'monster', 'level')
  return Number.isInteger(level) && level >= -1 && level <= 24
}

// The record for that. An HP the GM typed stays, as a change to the road map's.
export function roadMapRecord(json, road_map, edition) {
  const step = (kind, params) => ({ id: ulid(), on: true, v: 1, kind, params })
  const road = step('roadmap', { road_map, level: customField(json, 'monster', 'level'), edition: edition || 'remastered' })
  const { creature, reason } = apply(null, road)
  if (!creature) throw new Error(reason)
  const [{ hp: usual, lab_id }] = creature.stat_block.defense.hitpoints
  const hp = customField(json, 'monster', 'hp')
  const typed = Number.isInteger(hp) && hp > 0 && hp !== usual
  return { name: json.name.trim(), base: null, steps: [road, ...(typed ? [step('set', { target: `/stat_block/defense/hitpoints/@${lab_id}/hp`, text: `HP set to ${hp}`, value: hp })] : [])] }
}

// What the editor opens on a homebrew creature. own: the creature as the GM has it, which is what the
// row keeps (null for one from a road map, which has no original); value: the record, whose base also says what the Lab needs to know. edition: the module's.
export function homebrewRecord({ ref, lab_record: kept }, edition) {
  if (kept && !kept.base) return { own: null, value: kept }
  const own = kept?.base.json || ref.json
  const said = own.edition || (kept && ref.json.edition) || (alignmentOf(own) ? 'legacy' : edition) || 'remastered'
  const base = { json: { ...own, edition: said, schema_version: own.schema_version ?? 1.4 } }
  return { own, value: { name: kept?.name ?? own.name.trim(), base, steps: kept?.steps || [] } }
}
