// 6rxs.5: which creatures Monster Lab's editor can open. A published one always; a homebrew one
// ({ json }, content-ref.md "Fully custom blocks") once it has a whole stat block, which the Lab says.
import { missingNumbers } from '@521studios/monster-lab/whole'
import { refGameId } from './ids.js'
import { isCustomRef } from './model.js'
import { alignmentOf } from './oldRow.js'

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

// What the editor opens on a homebrew creature. own: the creature as the GM has it, which is what the
// row keeps; value: the record, whose base also says what the Lab needs to know. edition: the module's.
export function homebrewRecord({ ref, lab_record: kept }, edition) {
  const own = kept?.base.json || ref.json
  const said = own.edition || (kept && ref.json.edition) || (alignmentOf(own) ? 'legacy' : edition) || 'remastered'
  const base = { json: { ...own, edition: said, schema_version: own.schema_version ?? 1.4 } }
  return { own, value: { name: kept?.name ?? own.name.trim(), base, steps: kept?.steps || [] } }
}
