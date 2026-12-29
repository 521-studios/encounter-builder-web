// 6rxs.5: which creatures Monster Lab's editor can open. A published one always; a homebrew one
// ({ json }, content-ref.md "Fully custom blocks") once it has a whole stat block, which the Lab says.
import { missingNumbers } from '@521studios/monster-lab/whole'
import { refGameId } from './ids.js'
import { isCustomRef } from './model.js'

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

// The record that the editor opens on a homebrew creature. edition: the module's, for one that doesn't say.
export function homebrewRecord(json, edition) {
  const whole = { ...json, edition: json.edition || edition || 'remastered', schema_version: json.schema_version ?? 1.4 }
  return { name: json.name.trim(), base: { json: whole }, steps: [] }
}
