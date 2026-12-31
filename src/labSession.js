// 94yz: one creature row while Monster Lab's editor is open on it: what goes into the row
// when the editor reports a change or the GM changes the pronouns, initiative or alignment,
// which stay Encounter Builder's.
import { errorMessage } from './api/errors.js'
import { baseIds } from './ids.js'
import { overridesOf } from './instanceOverrides.js'
import { setCustomField } from './model.js'
import { buildMonsterRef, refWithIdentity } from './monsterRef.js'

const FIELDS = ['ref', 'lab_record', 'adjustment']
const pick = (row) => Object.fromEntries(FIELDS.filter((f) => row[f] !== undefined).map((f) => [f, row[f]]))
export const withFields = (row, fields) => ({ ...Object.fromEntries(Object.entries(row).filter(([k]) => !FIELDS.includes(k))), ...fields })

// The same change is made again by a redo under another id, and the server may reorder keys.
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v)
// tnuen: a switch to the other edition changes only the base.
const content = ({ name, base, steps }) => JSON.stringify(sorted({ name, base: [base?.entry_id, base?.game_id, base?.version], steps: steps.map(({ id, group, ...s }) => s) })) // eslint-disable-line no-unused-vars

// monster: the row as it was opened. value: the record the editor opened with. rest: the
// overrides that record can't hold. snapshot: the finished creature the row stood for.
// own: a homebrew creature as the GM has it, which the row keeps instead of the record's base.
// adjusted: the template that an old elite/weak row's adjustment means, or null.
// update(fn, undo): changes the row; resolves once that's saved, rejects if it's refused. undo:
// this puts a refused change back, so the refusal's error stays up.
// hold(): marks a change as unsaved until the function it returns is called, see holdUnsaved.
// onUndone(): a refused change is gone, so identity() has gone back.
export function labSession({ monster, value, rest, snapshot, own = null, adjusted = null, update, hold, onUndone = () => {} }) {
  const original = pick(monster)
  const ids = baseIds(original.ref)
  const opened = content(value)
  let made = null // the last finished report, null while the row is as it was opened
  let edits = {} // identity fields changed since
  let landed = { fields: original, made, edits } // what was last saved
  let round = 0 // goes up when the server refuses a change: saves from before it don't count
  let release = null

  const fields = () => {
    if (made) {
      const { name, steps, json, credits } = made
      const plain = !steps.length && !made.ref.base // the published creature, or a homebrew one, as it was
      const base = own ? { json: own } : made.base
      const ref = own && plain ? { json: name === own.name.trim() ? own : setCustomField(own, 'monster', 'name', name) } : made.ref
      return { ref: refWithIdentity(ref, { ...rest, ...edits }, json), adjustment: 'none', ...(plain ? {} : { lab_record: { name, base, steps, ...(credits ? { credits } : {}) } }) }
    }
    if (!Object.keys(edits).length) return original
    const ov = { ...overridesOf(original.ref), ...edits }
    if (adjusted) return { ref: buildMonsterRef({ ...ids, game_id: value.base.game_id }, [{ template: adjusted, creature: snapshot }], ov, snapshot), adjustment: 'none' }
    return { ...original, ref: refWithIdentity(original.ref, ov, snapshot) }
  }
  const write = async () => {
    const at = round
    const now = { fields: fields(), made, edits }
    try {
      await update((row) => withFields(row, now.fields))
      if (at === round) landed = now
    } catch (e) {
      if (at === round) {
        round++
        ;({ made, edits } = landed)
        update((row) => withFields(row, landed.fields), true).catch(() => {}) // the save's own error shows
        onUndone()
      }
      throw new Error(errorMessage(e)) // the editor shows this as it is
    }
  }

  const letGo = () => {
    release?.()
    release = null
  }

  return {
    // For the editor. A pending report isn't kept, only counted as unsaved.
    async onChange(record) {
      if (record.pending) {
        release ??= hold()
        if (record.failing) release.stall() // until a finished report ends the hold
        return
      }
      made = content(record) === opened ? null : record
      const saved = write()
      letGo()
      await saved
    },
    // The editor went back by itself: no finished report is coming.
    onRefused: letGo,
    identity: () => ({ ...rest, ...edits }),
    creature: () => made?.json || snapshot,
    setIdentity(changed) {
      edits = { ...edits, ...changed }
      write().catch(() => {})
    },
  }
}
