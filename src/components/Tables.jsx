import RemoveButton from './RemoveButton.jsx'
import WikiMarkdown from './WikiMarkdown.jsx'
import MonsterLine, { KillToggles } from './MonsterLine.jsx'
import TreasureLine from './TreasureLine.jsx'
import { emptyMonster, emptyTreasure, monsterTitle, rolledTreasure, rowFor, withKey } from '../model.js'
import { findCreature } from '../mergeLate.js'

// gql1.5 rollable tables (521-architect, encounter-lifecycle-bridge.md "Rollable
// tables"): a die and its printed rows. A run records rolls ({id, value}: what the die
// showed, so editing other rows never retargets one; a marked row stores its min). A roll of a
// creature or item row joins the encounter as `<table id>/<roll id>` (push, kills,
// release). Rolling is the GM's: Roll here, or mark the row a physical die landed on.

export function rollDie(die, random = Math.random) {
  const m = /^\s*(\d*)\s*d\s*(\d+|%)\s*$/i.exec(die || '')
  if (!m) return null
  const n = Number(m[1] || 1)
  const sides = m[2] === '%' ? 100 : Number(m[2])
  if (!n || !sides || n > 100 || sides > 1000) return null
  let total = 0
  for (let i = 0; i < n; i++) total += 1 + Math.floor(random() * sides)
  return total
}

export function rangeLabel(row, die) {
  const pct = /%/.test(die || '')
  const f = (v) => (pct ? String(v).padStart(2, '0') : String(v))
  return row.min === row.max ? f(row.min) : `${f(row.min)}–${f(row.max)}`
}

export { rowFor }

const kind = (row) => (row.monster ? 'creature' : row.treasure ? 'item' : 'text')

// rowProblems warns about rows as typed; they save anyway (a roll takes the first
// row covering it, as rowFor does).
export function rowProblems(rows, die) {
  const out = []
  const n = (v) => Math.round(Number(v) || 0) // as contentInput saves them
  const at = (r) => rangeLabel({ min: n(r.min), max: n(r.max) }, die)
  ;(rows || []).forEach((r, i) => {
    if (n(r.min) > n(r.max)) return out.push(`Row ${at(r)} runs backwards; no roll lands on it.`)
    for (let j = 0; j < i; j++)
      if (n(r.min) <= n(rows[j].max) && n(rows[j].min) <= n(r.max) && n(rows[j].min) <= n(rows[j].max))
        out.push(`Rows ${at(rows[j])} and ${at(r)} overlap; a roll of ${Math.max(n(r.min), n(rows[j].min))} lands on the first.`)
  })
  return out
}

const num = (v) => (v === '' ? '' : Number(v))

// onUpdate(fn, undo): changes the table as it is by then, see EncounterEditor's updateContentItem.
export function TableEditor({ table = {}, itemId, entryOf, entryFailed, onRetry, onChange, onUpdate, onRemove }) {
  const rows = table.rows || []
  const set = (fields) => onChange({ ...table, ...fields })
  const setRow = (i, fields) => set({ rows: rows.map((r, j) => (j === i ? { ...r, ...fields } : r)) })
  const removeRow = (i) => set({ rows: rows.filter((_, j) => j !== i) })
  // i8je: a Monster Lab change can land after its row moved, or after the creature went: then nothing
  // changes, and `lost` names it for the GM.
  const updateMonster = (i) => (fn, undo) =>
    onUpdate((now) => {
      const at = findCreature(rows, i, now.rows || [])
      return at < 0 ? { lost: monsterTitle(rows[i].monster, entryOf) || 'A creature' } : { table: { ...now, rows: now.rows.map((r, j) => (j === at ? { ...r, monster: fn(r.monster) } : r)) } }
    }, undo)
  const setKind = (i, k) =>
    setRow(i, {
      monster: k === 'creature' ? emptyMonster() : undefined,
      treasure: k === 'item' ? emptyTreasure() : undefined,
    })
  const addRow = () => {
    const next = rows.length ? (Number(rows[rows.length - 1].max) || 0) + 1 : 1
    set({ rows: [...rows, withKey({ min: next, max: next, text: '' })] })
  }
  return (
    <div className="content-table" data-testid="table">
      <RemoveButton className="remove-x-abs" label="table" onRemove={onRemove} />
      <span className="content-item-label">Table</span>
      <div className="line table-head">
        <label className="field grow">
          <span>Table name</span>
          <input aria-label="table name" placeholder="e.g. Wandering monsters" value={table.name || ''} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="field table-die">
          <span>Die</span>
          <input aria-label="table die" placeholder="d20" value={table.die || ''} onChange={(e) => set({ die: e.target.value })} />
        </label>
      </div>
      <ol className="table-rows">
        {rows.map((r, i) => (
          <li key={r._key || i} className="table-row-edit">
            <div className="line">
              <input aria-label={`row ${i + 1} from`} type="number" value={r.min} onChange={(e) => setRow(i, { min: num(e.target.value) })} />
              <span>–</span>
              <input aria-label={`row ${i + 1} to`} type="number" value={r.max} onChange={(e) => setRow(i, { max: num(e.target.value) })} />
              <select aria-label={`row ${i + 1} result`} value={kind(r)} onChange={(e) => setKind(i, e.target.value)}>
                <option value="text">Text only</option>
                <option value="creature">Places a creature</option>
                <option value="item">Gives an item</option>
              </select>
              <RemoveButton label={`row ${i + 1}`} onRemove={() => removeRow(i)} />
            </div>
            <textarea rows={3} aria-label={`row ${i + 1} text`} placeholder="The printed result" value={r.text || ''} onChange={(e) => setRow(i, { text: e.target.value })} />
            {r.monster && (
              <MonsterLine monster={r.monster} itemId={`${itemId}-row${i}`} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetry} onChange={(monster) => setRow(i, { monster })} onUpdate={onUpdate && updateMonster(i)} onRemove={() => setKind(i, 'text')} />
            )}
            {r.treasure && <TreasureLine treasure={r.treasure} creatures={[]} play={false} onChange={(treasure) => setRow(i, { treasure })} onRemove={() => setKind(i, 'text')} />}
          </li>
        ))}
      </ol>
      {rowProblems(rows, table.die).map((p, i) => (
        <p key={i} className="error" role="status">
          {p}
        </p>
      ))}
      <button type="button" className="link" onClick={addRow}>
        + row
      </button>
    </div>
  )
}

// gives(row): the name of what a row places or gives.
export function TableCard({ table = {}, gives = () => '', itemId, rolls = [], entryOf, entryFailed, onRetry, kills, onKill, disabled, releasedNotes = {}, onRolls, random, siblings, onOpenEncounter }) {
  const rows = table.rows || []
  const die = table.die || ''
  const add = (value) => onRolls([...rolls, { id: crypto.randomUUID().slice(0, 8), value }])
  const roll = () => add(rollDie(die, random))
  return (
    <div className="content-table" data-testid="table-card">
      <div className="line table-head">
        {disabled ? <h3 className="read-head">{table.name || 'Unnamed table'}</h3> : <strong>{table.name || 'Unnamed table'}</strong>}
        {!disabled &&
          (rollDie(die, () => 0) != null ? (
            <button type="button" onClick={roll}>
              Roll {die}
            </button>
          ) : (
            <span className="muted">Roll {die || 'your die'} and mark the row it lands on.</span>
          ))}
      </div>
      <table className="rolltable">
        <thead>
          <tr>
            <th scope="col">{die || 'Roll'}</th>
            <th scope="col">Result</th>
            {!disabled && <th scope="col" aria-label="mark rolled" />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const hits = rolls.filter((x) => rowFor(rows, x.value) === i).length
            return (
              <tr key={i} className={hits ? 'rolled' : undefined}>
                <td className="nowrap">{rangeLabel(r, die)}</td>
                <td>{r.text ? <WikiMarkdown block={false} text={r.text} encounters={siblings} onOpenEncounter={onOpenEncounter} /> : gives(r) || (r.monster ? 'A creature' : r.treasure ? 'An item' : '')}{hits > 1 ? ` (×${hits})` : ''}</td>
                {!disabled && <td><button type="button" className="link" aria-label={`mark row ${rangeLabel(r, die)} rolled`} onClick={() => add(Number(r.min) || 0)}>Mark</button></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      {rolls.length > 0 && (
        <ul className="table-rolls" aria-label={`${table.name || 'table'} rolls`}>
          {rolls.map((x) => {
            const r = rows[rowFor(rows, x.value)]
            if (!r)
              return (
                <li key={x.id}>
                  <div className="line roll-line">
                    <span className="muted">Rolled {x.value}: no row covers it.</span>
                    {!disabled && <RemoveButton label={`roll of ${x.value}`} onRemove={() => onRolls(rolls.filter((y) => y.id !== x.id))} />}
                  </div>
                </li>
              )
            return (
              <li key={x.id}>
                <div className="line roll-line">
                  <span>Rolled {rangeLabel(r, die)}{r.text && <>: <WikiMarkdown block={false} text={r.text} encounters={siblings} onOpenEncounter={onOpenEncounter} /></>}</span>
                  {!disabled && <RemoveButton label={`roll ${rangeLabel(r, die)}`} onRemove={() => onRolls(rolls.filter((y) => y.id !== x.id))} />}
                </div>
                {r.monster && (
                  <>
                    <MonsterLine monster={r.monster} itemId={`${itemId}/${x.id}`} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetry} disabled onChange={() => {}} />
                    {onKill && (
                      <KillToggles name={monsterTitle(r.monster, entryOf) || 'Creature'} itemId={`${itemId}/${x.id}`} count={r.monster.count} kills={kills} disabled={disabled} onKill={onKill} />
                    )}
                  </>
                )}
                {r.treasure && <TreasureLine treasure={rolledTreasure(r.treasure, x)} creatures={[]} play disabled releasedNote={releasedNotes[`${itemId}/${x.id}`]} onChange={() => {}} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
