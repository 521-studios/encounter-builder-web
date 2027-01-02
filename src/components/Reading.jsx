// fdh8c: what someone sees who can only read: a module shared to read or open to all, or a released
// room. Plain text in the words the print sheet uses, never a greyed field. A setting nobody filled in
// is left out; anything filled in is here.
import { Fragment } from 'react'
import {
  CURRENCIES,
  FOUGHT,
  REWARD_KIND_LABELS,
  ROOM_TYPE_LABELS,
  VARIANT_KINDS,
  activeVariant,
  exitKindWord,
  objectStatLine,
  outcomeOptions,
  ticks,
} from '../model.js'
import { BAND_LABELS } from '../pf2eRules.js'
import Facts from './Facts.jsx'
import MonsterLine from './MonsterLine.jsx'
import { SubsystemCard } from './Subsystems.jsx'
import { rangeLabel } from './Tables.jsx'
import TreasureLine from './TreasureLine.jsx'
import WikiMarkdown from './WikiMarkdown.jsx'

const either = new Intl.ListFormat('en-GB', { type: 'disjunction' })
const both = new Intl.ListFormat('en-GB')

export const partyText = ({ level, size }) => `Level ${level}, ${size} ${size === 1 ? 'PC' : 'PCs'}`

const Head = ({ name, kind }) => (
  <h3 className="read-head">
    {name}
    {kind && <span className="read-kind"> — {kind}</span>}
  </h3>
)
const Sub = (props) => <p className="muted" {...props} />

// Another room by its name, which opens it. rooms: undefined until they've loaded.
function RoomLink({ id, rooms, onOpen }) {
  const room = rooms?.find((r) => String(r.id) === String(id))
  if (!room) return rooms ? '(deleted encounter)' : 'Linked encounter…'
  return <button type="button" className="link" onClick={() => onOpen?.(room.id)}>{room.name || 'Untitled encounter'}</button>
}

const check = ({ skill, dc }) => [skill, Number(dc) > 0 && `DC ${dc}`].filter(Boolean).join(' ')

// --- The room's tabs ---

const PreconditionText = ({ p, rooms, onOpen }) => (
  <>
    {p.after_encounter_id && <RoomLink id={p.after_encounter_id} rooms={rooms} onOpen={onOpen} />}
    {p.after_encounter_id && p.note && ': '}
    {p.note}
  </>
)

export function ReadConfig({ enc, chapter, roomTools, party, partyError, rooms, onOpen }) {
  const waits = (enc.preconditions || []).filter((p) => p.after_encounter_id || p.note)
  const variants = enc.variants || []
  return (
    <>
      {partyError && <p className="error" role="alert">Couldn’t load the module’s party, so the one shown may be wrong.</p>}
      <Facts
        rows={[
          ...(roomTools ? [
            ['Chapter', chapter?.name],
            ['Room type', ROOM_TYPE_LABELS[enc.room_type || 'combat']],
            ['Happens after', waits.length > 0 && waits.map((p, i) => <div key={i}><PreconditionText p={p} rooms={rooms} onOpen={onOpen} /></div>)],
            ['Repeats', enc.repeats],
          ] : []),
          ['Printed threat', BAND_LABELS[enc.printed_threat]],
          ['Variants', variants.length > 0 && variants.map((v) => (
            <div key={v.id}>{v.name || 'Unnamed variant'} ({[VARIANT_KINDS[v.kind]?.toLowerCase(), v.default && 'default'].filter(Boolean).join(', ')})</div>
          ))],
          ['Treasure bundles', variants.length > 0 && Number(enc.treasure_bundles) > 0 && enc.treasure_bundles],
          ['Expected party', partyText(party)],
        ]}
      />
      {enc.notes && (
        <>
          <h3 className="read-section">Notes</h3>
          <WikiMarkdown text={enc.notes} encounters={rooms} onOpenEncounter={onOpen} />
        </>
      )}
    </>
  )
}

export function ReadExits({ exits, incoming, rooms, onOpen }) {
  return (
    <>
      {exits.length > 0 ? (
        <ul className="read-exits">
          {exits.map((ex, i) => {
            const more = [exitKindWord(ex.kind), ex.secret && 'secret', check(ex)].filter(Boolean)
            return (
              <li key={ex._key || i} data-testid="exit">
                {ex.to_encounter_id ? <RoomLink id={ex.to_encounter_id} rooms={rooms} onOpen={onOpen} /> : ex.label || 'External'}
                {ex.to_encounter_id && ex.label && `: ${ex.label}`}
                {more.length > 0 && <span className="muted"> · {more.join(' · ')}</span>}
              </li>
            )
          })}
        </ul>
      ) : <Sub>No exits.</Sub>}
      {incoming.length > 0 && (
        <div data-testid="exits-incoming">
          <h3 className="read-section">Ways in</h3>
          <ul className="read-exits">
            {incoming.map((inc) => (
              <li key={inc.id}>
                <RoomLink id={inc.id} rooms={rooms} onOpen={onOpen} />
                {inc.label && `: ${inc.label}`}
                {inc.connected && <span className="muted"> · two-way</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

// A released room's variant is how it was played, so it's said, not offered.
export function ReadVariant({ enc }) {
  const v = (enc.variants || []).find((x) => x.id === activeVariant(enc))
  return v ? <p data-testid="read-variant"><span className="muted">Played as</span> {v.name || 'Unnamed variant'}</p> : null
}

// How a released room ended, and the endings that didn't come about.
export function ReadEnding({ enc, xp, totalXp, siblings, onOpen }) {
  const options = outcomeOptions(enc)
  if (!options.length) return null
  const on = ticks(enc)
  const happened = options.filter((o) => on.includes(o.id))
  const replaced = happened.some((o) => o.replaces)
  const about = (o) => <>{o.note && <WikiMarkdown block={false} text={o.note} encounters={siblings} onOpenEncounter={onOpen} />}{o.note && o.replaces && ' '}{o.replaces && 'Its awards replace the combat XP.'}</>
  return (
    <div className="read-ending" data-testid="resolution-ticks">
      <p data-testid="resolution-state">
        <span className="muted">How it ended:</span> {both.format(happened.map((o) => o.name))}. {totalXp} XP{replaced && ` instead of the fight’s ${xp}`}.
      </p>
      {happened.filter((o) => o.note || o.replaces).map((o) => <p key={o.id}>{o.name}: {about(o)}</p>)}
      {options.filter((o) => !on.includes(o.id)).map((o) => (
        <p key={o.id}><span className="muted">Didn’t happen:</span> {o.id === FOUGHT ? 'The fight' : o.name}. {about(o)}</p>
      ))}
    </div>
  )
}

// --- The room's rows ---

// Which variants a row is in, and what earns it. Nothing to say for a row that's in all, always.
export function ReadTags({ variants, onlyIn, outcomes, ifResolved, label }) {
  const names = (options, ids) => either.format((options || []).filter((o) => ids?.includes(o.id)).map((o) => o.name || 'Unnamed variant'))
  const only = names(variants, onlyIn)
  const earned = names(outcomes, ifResolved) || (ifResolved?.length > 0 && 'an outcome that’s gone')
  return (
    <>
      {only && <Sub data-testid="read-only-in">Only in {only}</Sub>}
      {earned && <Sub data-testid="read-earned">{label} {earned}</Sub>}
    </>
  )
}

function ReadClue({ clue = {}, found, siblings, selfId, onOpen }) {
  const by = check(clue.check || {})
  const after = (clue.after || []).filter((id) => id !== selfId)
  return (
    <>
      <Head name={clue.name || 'Unnamed clue'} kind="CLUE" />
      {found != null && <p>{found ? 'Found' : 'Not found'}</p>}
      {(by || after.length > 0) && (
        <p data-testid="clue-trigger">
          <span className="muted">{by}{by && after.length > 0 && ' · '}{after.length > 0 && 'needs '}</span>
          {after.map((id, i) => <Fragment key={id}>{i > 0 && ', '}<RoomLink id={id} rooms={siblings} onOpen={onOpen} /></Fragment>)}
          {after.length > 0 && <span className="muted"> first</span>}
        </p>
      )}
      {clue.text && <WikiMarkdown text={clue.text} encounters={siblings} onOpenEncounter={onOpen} />}
    </>
  )
}

function ReadTable({ table = {}, itemId, siblings, onOpen, ...entries }) {
  return (
    <>
      <Head name={table.name || 'Unnamed table'} />
      <table className="rolltable">
        <thead>
          <tr>
            <th scope="col">{table.die || 'Roll'}</th>
            <th scope="col">Result</th>
          </tr>
        </thead>
        <tbody>
          {(table.rows || []).map((r, i) => (
            <tr key={r._key || i}>
              <td className="nowrap">{rangeLabel(r, table.die)}</td>
              <td>
                {r.text && <p><WikiMarkdown block={false} text={r.text} encounters={siblings} onOpenEncounter={onOpen} /></p>}
                {r.monster && <MonsterLine monster={r.monster} itemId={`${itemId}-row${i}`} {...entries} disabled />}
                {r.treasure && <TreasureLine treasure={r.treasure} creatures={[]} play={false} disabled />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

// One row that has fields where it's written. The others (text, pictures, creatures…) draw themselves.
// found, points: a run's; undefined in a module.
export function ReadRow({ row: c, siblings, selfId, onOpen, found, points, ...entries }) {
  const text = (t) => t && <WikiMarkdown text={t} encounters={siblings} onOpenEncounter={onOpen} />
  switch (c.type) {
    case 'pool': {
      const by = check(c.pool?.gate || {})
      return (c.pool?.name || by) ? <div className="read-pool"><Head name={c.pool.name || 'Treasure'} kind={by && `found by ${by}`} /></div> : null
    }
    case 'coin': {
      const parts = CURRENCIES.filter((k) => c.coin?.[k] > 0).map((k) => `${c.coin[k]} ${k}`)
      return parts.length ? <p><strong>Coin</strong> {parts.join(', ')}</p> : null
    }
    case 'xp_award': {
      const { amount, reason } = c.xp_award || {}
      return amount || reason ? <p><strong>{amount || 0} XP</strong>{reason && `: ${reason}`}</p> : null
    }
    case 'reward': {
      const kind = REWARD_KIND_LABELS[c.reward?.kind || 'information']
      return <><Head name={c.reward?.label || kind} kind={c.reward?.label && kind.toUpperCase()} />{text(c.reward?.description)}</>
    }
    case 'resolution': {
      const r = c.resolution || {}
      return <><Head name={r.name || 'Unnamed resolution'} kind="RESOLUTION" />{text(r.note)}{r.replaces_combat_xp && <p>Its awards replace the combat XP.</p>}</>
    }
    case 'object': {
      const stats = objectStatLine(c.object)
      return (
        <>
          <Head name={c.object?.name || 'Unnamed object'} kind="OBJECT" />
          {stats && <p>{stats.split(/\b(AC|Hardness|HP|BT)\b/).map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t))}</p>}
          {text(c.object?.text)}
        </>
      )
    }
    case 'clue':
      return <ReadClue clue={c.clue} found={found} siblings={siblings} selfId={selfId} onOpen={onOpen} />
    case 'table':
      return <ReadTable table={c.table} itemId={c.id} siblings={siblings} onOpen={onOpen} {...entries} />
    case 'subsystem':
      return <><Head name={c.subsystem?.name || 'Unnamed subsystem'} kind={(c.subsystem?.kind || 'subsystem').toUpperCase()} /><SubsystemCard subsystem={c.subsystem} points={points} siblings={siblings} onOpenEncounter={onOpen} print /></>
    default:
      return null
  }
}
