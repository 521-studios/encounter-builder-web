import { idProblem, nameWithout } from '../entryIds.js'
import { Fragment, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { formatGp } from '@521studios/pfsrd2-display'
import {
  isCombatRoom,
  hasThreat,
  roomTypeLabel,
  gameIdOf,
  isCustomTreasure,
  hasTreasureContent,
  REWARD_KIND_LABELS,
  CURRENCIES,
  skillCheckLabel,
  SKILL_CHECK_DEGREES,
  SKILL_CHECK_DEGREE_LABELS,
  migrateContent,
  withRolls,
  afflictionEntry,
  lineEntry,
  monsterInput,
  monsterTitle,
  objectStatLine,
  outcomeOptions,
  FOUGHT,
} from '../model.js'
import { bandLabel } from '../pf2eRules.js'
import { hazardComplexity, xpText } from '../budget.js'
import { creatureHeader } from '../creatureHeader.js'
import WikiMarkdown from './WikiMarkdown.jsx'
import TreasureBudget from './TreasureBudget.jsx'
import { rangeLabel, rowFor } from './Tables.jsx'
import { clueTrigger } from './Clues.jsx'
import { SubsystemCard } from './Subsystems.jsx'
import MonsterView from './MonsterView.jsx'
import { overridesOf, overridesSummary } from '../instanceOverrides.js'
import HazardView from './HazardView.jsx'
import AfflictionView from './AfflictionView.jsx'

// A read-only, print-friendly sheet for the CURRENT encounter — the GM's paper
// copy. It reuses the same stat-block components the editor expands lazily
// (MonsterView/HazardView/AfflictionView), but mounts ALL of them up front (no
// showBlock gate) and renders the metadata as static text instead of form
// controls, so browser print / Save-as-PDF produces a clean handout. Rendered as
// a full-screen overlay from the editor (reusing its already-loaded enc + budget);
// the screen-only toolbar triggers window.print() once the blocks have loaded.
// Print CSS in styles.css hides everything but .print-sheet at @media print.
//
// Scope is a single encounter (the chapter map is chapter-level, not per-encounter
// — see u7dd). Value totals come from the shared TreasureBudget panel; the per-item
// list shows name + qty (the reliable, fetch-free fields), not per-line prices.

const noop = () => {}

// 7evuv: an entry that prints taller than this (CSS px, about 3/4 of a Letter or A4 page)
// may break across pages; under it, one still fits below the title.
const KEEP_WHOLE = 720
const PAPER_WIDTH = 700
// A screen narrower than the paper (a phone) wraps the text into a taller entry.
const printedHeight = (e) => e.offsetHeight * Math.min(1, e.offsetWidth / PAPER_WIDTH)

const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)

// A derived (composed/runed) ref carries a base + modifications; its resolved
// item lives in ref.json. Mirrors budget.js's private isDerived.
const isDerivedRef = (t) => Boolean(t.ref?.base || t.ref?.modifications)

export function treasureName(t, entryOf) {
  if (isCustomTreasure(t)) return t.ref?.json?.name || 'Custom item'
  if (isDerivedRef(t)) {
    const j = t.ref?.json
    return j?.name || j?.stat_block?.name || 'Item'
  }
  const gid = gameIdOf(t)
  return (entryOf && entryOf(gid)?.name) || (gid ? nameWithout(gid, 'item') : 'Item')
}

// What a table's row places or gives, as the row's own card names it.
function rowGives(r, entryOf) {
  if (r.monster) {
    const name = monsterTitle(r.monster, entryOf) || (r.monster.ref?.json ? 'Custom creature' : '')
    return name && (r.monster.count > 1 ? `${name}\u00a0(${r.monster.count})` : name)
  }
  if (!hasTreasureContent(r.treasure || {})) return ''
  return `${r.treasure.qty > 1 ? `${r.treasure.qty} × ` : ''}${treasureName(r.treasure, entryOf)}`
}

// Two creatures with the same key print the same block.
const blockKey = (m) => JSON.stringify([m.ref, m.adjustment || 'none', m.nickname?.trim() || '', m.loadout_seeded, monsterInput(m).loadout])

function hazardLevel(h, entryOf) {
  const e = lineEntry(h, entryOf)
  return e ? (e.hazard || e).level : null
}

function afflictionLabel(a, entryOf) {
  const e = lineEntry(a, entryOf)
  const af = e ? afflictionEntry(e).affliction || e : null
  if (!af) return null
  const kind = capitalize(af.affliction_type || 'affliction')
  return af.level != null ? `${kind} ${af.level}` : af.level_text ? `${kind} ${af.level_text}` : kind
}

export default function EncounterPrintSheet({ enc, budget, effectiveParty, siblings = [], onClose }) {
  // egmm: a Combat room with no creature/hazard/affliction gets no difficulty; other types show their name.
  const challenges = migrateContent(withRolls(enc)).some((c) => c.type === 'monster' || c.type === 'hazard' || c.type === 'affliction')
  const rated = hasThreat(budget.roomType) && challenges
  const exits = enc.exits || []
  // Walk the single ordered content list — the post-ugom source of truth — so the
  // sheet mirrors the GM's arrangement (prose, creatures, gated treasure pools, …)
  // instead of regrouping into fixed category sections and dropping the pool/gate
  // structure. `keyed()` always populates enc.content; `?? migrateContent` only fires
  // for a raw/legacy encounter (content absent), never for a migrated-but-empty one.
  // Memoized on enc: the fallback mints fresh UUIDs, so recomputing every render would
  // give unstable keys and remount the lazy stat-block views on each editor re-render.
  const items = useMemo(() => enc.content ?? migrateContent(enc), [enc])
  const entryOf = budget.entryOf
  const exitTargetName = (id) => {
    const t = siblings.find((s) => String(s.id) === String(id))
    return t ? t.name || 'Untitled' : null
  }

  // pugtw: a table's creature gets its block once, and none if the sheet has the same one already.
  const blocks = new Set(items.filter((c) => c.type === 'monster' && c.monster).map((c) => blockKey(c.monster)))
  const creatureEntry = (m, key, from) => {
    const gid = gameIdOf(m)
    if (!gid && !m.ref?.json?.stat_block) return null // a custom creature has no id
    const hdr = creatureHeader(entryOf ? entryOf(gid) : null, m)
    const count = m.count || 1
    const name = monsterTitle(m, entryOf) || 'Custom creature' // syys: the same title as the row
    const own = monsterTitle({ ...m, nickname: '' }, entryOf) // pugmq: under a nickname, what it is in the book
    return (
      <div className="print-entry" data-testid="print-monster" key={key}>
        <h3 className="print-entry-head">
          {name}{own && own !== name && (entryOf?.(gid) || m.ref?.json) && <span className="print-entry-own"> ({own})</span>}{count > 1 ? `\u00a0(${count})` : ''}
          {hdr.level != null && <span className="print-entry-level"> — CREATURE {hdr.level}</span>}
          {from && <span className="print-entry-own"> · from {from}</span>}
        </h3>
        {overridesSummary(overridesOf(m.ref)) && (
          <p className="print-overrides" data-testid="print-overrides">{overridesSummary(overridesOf(m.ref))}</p>
        )}
        <MonsterView monster={m} onChange={noop} disabled print />
      </div>
    )
  }

  // 7xeg7: a reward earned only under some outcomes says which, in the editor's words.
  // The sheet prints every variant's rows, so it names every variant's outcomes. With no
  // resolution left, a reward for the fight is simply earned.
  const outcomes = outcomeOptions({ content: items })
  const earnedIf = (c) => c.if_resolved?.length > 0 && (outcomes.length > 0 || !c.if_resolved.includes(FOUGHT)) && (
    <span className="print-entry-own"> · if {outcomes.filter((o) => c.if_resolved.includes(o.id)).map((o) => o.name).join(' or ') || 'an outcome'}</span>
  )

  // Render one content item by type, in place. Returns null for a blank in-progress
  // row (no creature/loot/text yet) so a half-filled item doesn't print as noise.
  const renderItem = (c, i) => {
    const key = c.id || i
    switch (c.type) {
      case 'markdown':
      case 'box_text': {
        const b = c.markdown || {}
        if (!b.title && !b.body) return null
        return (
          <section className={`print-section${c.type === 'box_text' ? ' print-boxtext' : ''}`} key={key} data-testid="print-block">
            {b.title && <h2 className="print-block-title">{b.title}</h2>}
            {b.body && <WikiMarkdown text={b.body} encounters={siblings} onOpenEncounter={noop} />}
          </section>
        )
      }
      case 'monster':
        return creatureEntry(c.monster || {}, key)
      case 'table': {
        const { name, die, rows } = c.table || {}
        const shown = (rows || []).map((r) => ({ ...r, gives: rowGives(r, entryOf) })).filter((r) => r.text?.trim() || r.gives)
        if (!shown.length) return null
        const rolls = enc.rolled?.[c.id] || [] // h972h: a run's, which the totals count
        const fresh = shown.filter((r) => r.monster && !blocks.has(blockKey(r.monster)) && blocks.add(blockKey(r.monster)))
        return (
          <Fragment key={key}>
            <section className="print-section" data-testid="print-table">
              <h2 className="print-block-title">{name || 'Unnamed table'}</h2>
              <table className="rolltable">
                <thead>
                  <tr>
                    <th scope="col">{die || 'Roll'}</th>
                    <th scope="col">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r, n) => (
                    <tr key={n}>
                      <td className="nowrap">{rangeLabel(r, die)}</td>
                      <td>{r.text && <WikiMarkdown block={false} text={r.text} encounters={siblings} onOpenEncounter={noop} />}{r.text && r.gives ? ' ' : ''}{r.gives && <strong>{r.gives}</strong>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rolls.length > 0 && (
                <ul className="table-rolls" data-testid="print-rolls">
                  {rolls.map((x) => {
                    const r = rows[rowFor(rows, x.value)]
                    const what = r && (r.text?.trim() ? <WikiMarkdown block={false} text={r.text} encounters={siblings} onOpenEncounter={noop} /> : rowGives(r, entryOf))
                    return <li key={x.id}>{r ? <>Rolled {rangeLabel(r, die)}{what && <>: {what}</>}</> : `Rolled ${x.value}: no row covers it.`}</li>
                  })}
                </ul>
              )}
            </section>
            {fresh.map((r, n) => creatureEntry({ ...r.monster, count: 1 }, `${key}/${n}`, name || 'a table'))}
          </Fragment>
        )
      }
      case 'hazard': {
        const h = c.monster || {}
        const gid = gameIdOf(h)
        if (!gid && !h.ref?.json) return null
        const level = hazardLevel(h, entryOf)
        const count = h.count || 1
        const name = h.nickname || lineEntry(h, entryOf)?.name || (gid ? nameWithout(gid, 'hazard') : 'Custom hazard')
        return (
          <div className="print-entry" data-testid="print-hazard" key={key}>
            <h3 className="print-entry-head">
              {name}{count > 1 ? `\u00a0(${count})` : ''}
              {level != null && <span className="print-entry-level"> — HAZARD {level}{lineEntry(h, entryOf) && !hazardComplexity(h, entryOf) ? ', complexity unknown' : ''}</span>}
            </h3>
            <HazardView gameId={gid} json={h.ref?.json} print />
          </div>
        )
      }
      case 'affliction': {
        const a = c.monster || {}
        const gid = gameIdOf(a)
        if (!gid && !a.ref?.json) return null
        const label = afflictionLabel(a, entryOf)
        const count = a.count || 1
        const name = lineEntry(a, entryOf)?.name || (gid ? nameWithout(gid, 'affliction') : 'Custom affliction')
        return (
          <div className="print-entry" data-testid="print-affliction" key={key}>
            <h3 className="print-entry-head">
              {name}{count > 1 ? `\u00a0(${count})` : ''}
              {label && <span className="print-entry-level"> — {label}</span>}
            </h3>
            <AfflictionView gameId={gid} json={a.ref?.json} print />
          </div>
        )
      }
      case 'object': {
        const o = c.object || {}
        const stats = objectStatLine(o)
        if (!o.name && !stats && !o.text) return null
        return (
          <div className="print-object" data-testid="print-object" key={key}>
            <h3 className="print-entry-head">
              {o.name || 'Object'}
              <span className="print-entry-level"> — OBJECT</span>
            </h3>
            {stats && (
              <p>
                {/* Bold labels, as the book prints them. */}
                {stats.split(/\b(AC|Hardness|HP|BT)\b/).map((t, i) => (i % 2 ? <strong key={i}>{t}</strong> : t))}
              </p>
            )}
            {o.text && <WikiMarkdown text={o.text} encounters={siblings} onOpenEncounter={noop} />}
          </div>
        )
      }
      case 'skill_check': {
        const s = c.skill_check || {}
        if (!s.skill && !(s.dc > 0)) return null
        return (
          <div className="print-skill-check" data-testid="print-skill-check" key={key}>
            <h3 className="print-entry-head">{skillCheckLabel(s)}</h3>
            {s.description && <WikiMarkdown text={s.description} encounters={siblings} onOpenEncounter={noop} />}
            {s.outcomes && SKILL_CHECK_DEGREES.some((d) => (s.outcomes[d] || '').trim()) && (
              <ul className="print-outcomes">
                {SKILL_CHECK_DEGREES.filter((d) => (s.outcomes[d] || '').trim()).map((d) => (
                  <li key={d}><strong>{SKILL_CHECK_DEGREE_LABELS[d]}</strong> <WikiMarkdown block={false} text={s.outcomes[d]} encounters={siblings} onOpenEncounter={noop} /></li>
                ))}
              </ul>
            )}
          </div>
        )
      }
      case 'pool': {
        // A treasure-pool HEADER: the loot items that follow it (until the next pool)
        // are its finds; a discovery gate reads "found by Skill DC N". A bare default pool
        // (no name, no gate) is a positional no-op — nothing to print.
        const p = c.pool || {}
        const gate = p.gate
        const hasGate = gate && (gate.skill || gate.dc)
        if (!p.name && !hasGate) return null
        return (
          <div className="print-pool" data-testid="print-pool" key={key}>
            <h2 className="print-pool-head">
              {p.name || 'Treasure'}
              {hasGate && (
                <span className="print-pool-gate"> — found by {gate.skill || 'Skill'}{gate.dc ? ` DC ${gate.dc}` : ''}</span>
              )}
            </h2>
          </div>
        )
      }
      case 'treasure': {
        const t = c.treasure || {}
        if (!hasTreasureContent(t)) return null
        const gid = isDerivedRef(t) ? '' : gameIdOf(t)
        const why = !entryOf?.(gid) && (idProblem(gid)?.pick || budget.failedOf?.(gid)) ? idProblem(gid) : null // not while it's only loading
        return (
          <div className="print-treasure-line" data-testid="print-treasure-item" key={key}>
            {(t.qty || 1) > 1 ? `${t.qty} × ` : ''}{treasureName(t, entryOf)}
            {t.masked ? ` (masked: ${t.mask_label || 'Unidentified Item'})` : ''}
            {t.state && t.state !== 'intact' ? ` — ${t.state}` : ''}
            {earnedIf(c)}
            {why && <p className="error">{why.whole}</p>}
          </div>
        )
      }
      case 'coin': {
        const coin = c.coin || {}
        const parts = CURRENCIES.map((cc) => [cc, coin[cc] || 0]).filter(([, n]) => n > 0)
        if (!parts.length) return null
        return (
          <p className="print-coin" data-testid="print-coin" key={key}>
            Coin: {parts.map(([cc, n]) => `${n} ${cc}`).join(' · ')}
            {earnedIf(c)}
          </p>
        )
      }
      case 'xp_award': {
        const a = c.xp_award || {}
        if (!(a.amount > 0)) return null
        return <p className="print-xp" key={key}>{a.amount} XP{a.reason ? ` — ${a.reason}` : ''}{earnedIf(c)}</p>
      }
      case 'image': {
        const img = c.image || {}
        if (!img.url) return null
        return (
          <figure className="print-image" data-testid="print-image" key={key}>
            <img src={img.url} alt={img.alt || ''} />
            {img.caption && <figcaption>{img.caption}</figcaption>}
          </figure>
        )
      }
      case 'reward': {
        const r = c.reward || {}
        if (!r.label && !r.description) return null
        return (
          <div className="print-reward" data-testid="print-reward" key={key}>
            <h3 className="print-entry-head">{REWARD_KIND_LABELS[r.kind] || r.kind}: {r.label || ''}{earnedIf(c)}</h3>
            {r.description && <WikiMarkdown text={r.description} encounters={siblings} onOpenEncounter={noop} />}
          </div>
        )
      }
      case 'clue': {
        const k = c.clue || {}
        const trigger = clueTrigger(k, siblings, enc.id)
        if (!k.name && !k.text && !trigger) return null
        return (
          <div className="print-object" data-testid="print-clue" key={key}>
            <h3 className="print-entry-head">
              {k.name || 'Unnamed clue'}
              <span className="print-entry-level"> — CLUE</span>
            </h3>
            {trigger && <p>{trigger}</p>}
            {k.text && <WikiMarkdown text={k.text} encounters={siblings} onOpenEncounter={noop} />}
          </div>
        )
      }
      case 'subsystem': {
        const s = c.subsystem || {}
        if (!s.name && !s.text && !s.obstacles?.length && !s.thresholds?.length) return null
        return (
          <div className="print-object" data-testid="print-subsystem" key={key}>
            <h3 className="print-entry-head">
              {s.name || 'Unnamed subsystem'}
              <span className="print-entry-level"> — {(s.kind || 'subsystem').toUpperCase()}</span>
            </h3>
            <SubsystemCard subsystem={s} siblings={siblings} onOpenEncounter={noop} print />
          </div>
        )
      }
      case 'resolution': {
        const r = c.resolution || {}
        if (!r.name && !r.note) return null
        return (
          <div className="print-object" data-testid="print-resolution" key={key}>
            <h3 className="print-entry-head">
              {r.name || 'Unnamed resolution'}
              <span className="print-entry-level"> — RESOLUTION</span>
            </h3>
            {r.note && <WikiMarkdown text={r.note} encounters={siblings} onOpenEncounter={noop} />}
            {r.replaces_combat_xp && <p>Its awards replace the combat XP.</p>}
          </div>
        )
      }
      default:
        return null
    }
  }

  const page = useRef(null)
  // 7evuv: a long entry kept in one piece would leave most of the page before it blank,
  // so it may break across pages. Set as printing starts, when the blocks have loaded.
  useEffect(() => {
    const mark = () => page.current?.querySelectorAll('.print-entry, .print-object').forEach((e) => e.classList.toggle('print-entry--long', printedHeight(e) > KEEP_WHOLE))
    window.addEventListener('beforeprint', mark)
    return () => window.removeEventListener('beforeprint', mark)
  }, [])
  // Portal to <body> so the sheet is NOT nested inside the editor's `.main`
  // (overflow-y: auto, height-constrained). Nested, the @media print rules
  // couldn't lift it out of that clipping container or above the hidden editor
  // content; at body level, print can simply hide #root and let the sheet flow
  // from the top of the page. Context/props still flow — a portal stays in the
  // React tree, only the DOM parent changes.
  return createPortal(
    <div className="print-sheet" data-testid="print-sheet" data-pf-theme="light">
      <div className="print-toolbar">
        <button type="button" onClick={() => window.print()}>Save as PDF / Print</button>
        <button type="button" className="link" onClick={onClose}>Close</button>
        <span className="muted">Wait for stat blocks to load, then print.</span>
      </div>

      {/* bc0v: one white page with one shadow, so no seams show between rows. */}
      <div className="print-page" ref={page}>
      <header className="print-head">
        <h1 className="print-name">{enc.name || 'Untitled encounter'}</h1>
        <p className="print-meta">
          {(rated || !isCombatRoom(budget.roomType)) && (
            <>
              <span className="print-difficulty" data-testid="print-difficulty">
                {rated
                  ? `${isCombatRoom(budget.roomType) ? '' : `${roomTypeLabel(budget.roomType)} room · `}${bandLabel(budget)}, party level ${effectiveParty.level}`
                  : roomTypeLabel(budget.roomType)}
              </span>
              {' · '}
            </>
          )}
          Treasure {formatGp(budget.cp)}
          {budget.totalXp > 0 || budget.totalUnrated ? ` · ${xpText(budget.totalXp, budget.totalUnrated)}` : ''}
          {' · '}{effectiveParty.size} PCs
        </p>
      </header>

      {/* The encounter body, in the GM's own order (prose, creatures, skill checks,
          treasure pools with their gated loot, coin, XP, rewards). */}
      {items.map(renderItem)}

      {enc.notes && (
        <section className="print-section">
          <h2>GM Notes</h2>
          <WikiMarkdown text={enc.notes} encounters={siblings} onOpenEncounter={noop} />
        </section>
      )}

      {exits.length > 0 && (
        <section className="print-section">
          <h2>Exits</h2>
          <ul>
            {exits.map((ex, i) => {
              const target = ex.to_encounter_id ? exitTargetName(ex.to_encounter_id) : null
              const dest = ex.to_encounter_id ? (target || '(deleted encounter)') : (ex.label || 'External')
              const via = ex.to_encounter_id && ex.label ? ` (${ex.label})` : ''
              return <li key={ex._key || i}>→ {dest}{via}</li>
            })}
          </ul>
        </section>
      )}

      <TreasureBudget budget={budget} partyLevel={effectiveParty.level} partySize={effectiveParty.size} hasChallenges={challenges} />
      </div>
    </div>,
    document.body,
  )
}
