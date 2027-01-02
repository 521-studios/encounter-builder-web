import { useRef, useState } from 'react'
import { gameIdOf, CONTENT_SECTIONS, CONTENT_TYPE_LABELS, emptyContentItem, creatures as listCreatures, creatureName, inVariant, monsterTitle, hasTreasureContent, REWARD_TYPES, FOUGHT } from '../model.js'
import { refGameId, sameRef } from '../ids.js'
import { idProblem, nameWithout } from '../entryIds.js'
import { RowVariants, TagChips } from './Variants.jsx'
import { ResolutionEditor } from './Resolutions.jsx'
import { ObjectEditor } from './Objects.jsx'
import { ClueEditor, ClueCard } from './Clues.jsx'
import { TableEditor, TableCard } from './Tables.jsx'
import { SubsystemEditor, SubsystemCard } from './Subsystems.jsx'
import MonsterLine from './MonsterLine.jsx'
import HazardLine from './HazardLine.jsx'
import AfflictionLine from './AfflictionLine.jsx'
import SkillCheckEditor from './SkillCheckEditor.jsx'
import MarkdownBlock from './MarkdownBlock.jsx'
import TreasureLine from './TreasureLine.jsx'
import PageCite from './PageCite.jsx'
import { treasureName } from './EncounterPrintSheet.jsx'
import { ReadRow, ReadTags } from './Reading.jsx'
import { PoolHeaderEditor, CoinEditor, XPAwardEditor, RewardEditor, ImageEditor } from './ContentEditors.jsx'

// fdh8c: the rows a reader gets as text (Reading.jsx); the others draw themselves so when disabled.
const READ_ROWS = new Set(['pool', 'coin', 'xp_award', 'reward', 'resolution', 'object', 'clue', 'table', 'subsystem'])

// The unified "Encounter" content list: one ordered, drag-reorderable sequence of
// every item type (text / box-text / monster / hazard / affliction / skill-check /
// treasure-pool header / treasure / coin / XP award / reward), replacing the separate
// Description, Challenges, and Rewards tabs. A single "+ Add" opens a dialog whose
// choices are grouped into Text / Challenges / Rewards; each row has a drag handle.
// The parent owns the data (content) + persistence via the handlers.
export default function EncounterContent({
  content,
  entryOf,
  entryFailed,
  onRetryEntries,
  released, // it can only be read: shared to read, or released
  releasedNotes = {}, // w0hv: what each released line kept back, by line id
  siblings,
  onOpenEncounter,
  onSetItem,
  onUpdateItem,
  moduleNote, // 6rxs.4: in a run, what a creature's editor says: the change goes to the module
  onAdd,
  onRemove,
  onReorder,
  onAddLoadoutToTreasure,
  kills,
  onKill,
  uploadImage,
  monsterImages, // evzz: { fromFile, fromLink }
  play = true,
  variants,
  active = '',
  ticked = [],
  found = [], // gql1.10: the run's found clue ids
  onFound = () => {},
  rolled = {}, // gql1.5: the run's rolls per table id
  onRolled = () => {},
  points = {}, // gql1.6: the run's tally per subsystem id
  onPoints = () => {},
  selfId,
  chapters = [], // gql1.10: for the clue's needs-first picker
  chapterId,
  types, // qkv8e: the only ones offered, outside a room (Story.jsx)
  place = 'encounter',
}) {
  const dialogRef = useRef(null)
  const [dragId, setDragId] = useState(null)
  const [mdEditing, setMdEditing] = useState(() => new Set()) // markdown/box_text item ids in edit mode
  const toggleMd = (id, on) =>
    setMdEditing((s) => {
      const n = new Set(s)
      if (on) n.add(id)
      else n.delete(id)
      return n
    })

  // A run's off row says which variants it's for (design, #211); gear follows its creature.
  const onlyInNames = (c) => {
    const from = c.treasure?.from_creature
    const owner = from ? content.find((x) => x.id === from.slice(0, from.lastIndexOf(':'))) : c
    return (variants || []).filter((v) => owner?.only_in?.includes(v.id)).map((v) => v.name || 'Unnamed variant').join(' or ')
  }
  // gql1.4: a run hides other variants' rows (one toggle brings them back,
  // dimmed); a module, where they're authored, always shows them dimmed.
  const [showOff, setShowOff] = useState(false)
  const off = content.filter((c) => !inVariant(content, c, active) && !(play && c.type === 'resolution'))
  // A run ticks outcomes under "How it ended", so it drops their authored rows (#209 design nit).
  const shown = play ? content.filter((c) => c.type !== 'resolution' && (showOff || inVariant(content, c, active))) : content

  // n4ol: the outcomes a reward can be earned under, and the rewards still pending.
  // Fought is built in (521-architect #48), offered only once a resolution row exists.
  const outcomesIn = (items) => {
    const rows = items.filter((c) => c.type === 'resolution').map((c) => ({ id: c.id, name: c.resolution?.name || 'Unnamed resolution' }))
    return [{ id: FOUGHT, name: 'Fought' }, ...rows]
  }
  const offered = outcomesIn(content.filter((c) => inVariant(content, c, active)))
  const outcomes = offered.length > 1 ? offered : []
  const ticks = ticked.length ? ticked : [FOUGHT]
  const pending = (c) => Boolean(c.if_resolved?.length) && !c.if_resolved.some((id) => ticks.includes(id))
  const outcomeNames = (ids) => outcomes.filter((o) => ids.includes(o.id)).map((o) => o.name).join(' or ')

  const creatures = listCreatures(content, (c) => creatureName(c, entryOf)) // 77l2 gear sources

  // "Treasure: +1 striking dagger", so a screen reader can tell one row's page field from the next.
  const pageLabel = (c) => {
    const t = c.treasure?.ref
    const name = c.monster ? creatureName(c, entryOf) : t ? t.json?.name || entryOf?.(refGameId(t))?.name : c.pool?.name || c.xp_award?.reason || c.reward?.label
    const type = CONTENT_TYPE_LABELS[c.type] || c.type
    return name ? `${type}: ${name}` : type
  }

  const add = (type) => {
    const item = emptyContentItem(type)
    onAdd(item)
    if (item.type === 'markdown' || item.type === 'box_text') toggleMd(item.id, true) // a fresh section opens in edit mode
    dialogRef.current?.close()
    // mysy: closing the dialog hands focus back to + Add, where typing reopened it and
    // added empty rows. Put it in the new row's first field instead (its search, the
    // body text, Coin's gp…). After the close, which restores focus to + Add itself.
    // A section's body comes before its optional title, and a Coin row's gp before pp:
    // that's what the GM types.
    requestAnimationFrame(() => {
      const row = document.querySelector(`#content-item-${item.id}`)
      if (!row || row.contains(document.activeElement)) return // it focused its own (a search box)
      const field = row.querySelector('textarea, input[aria-label="gp"]') || row.querySelector('input, select')
      field?.focus()
      field?.select?.() // typing replaces a starting 0, not "012"
    })
  }

  // gql1.8: a creature's gear line whose item the book's treasure already lists (a
  // line with the same item and no creature). EB never merges on its own; the GM
  // can fold the gear into that line in one click.
  const sameItem = (a, b) => sameRef(a.ref, b.ref) && (a.variant || '') === (b.variant || '')
  const printedTwin = (c) =>
    c.treasure?.from_creature ? content.find((x) => x.type === 'treasure' && x.treasure && !x.treasure.from_creature && sameItem(x.treasure, c.treasure)) : null

  const setItem = (c, fields) => onSetItem(c.id, fields, c) // c: the row the edit was made from (cs7c)
  // fdh8c: what a table's row places or gives, by name; '' until its entry has loaded.
  const gives = (r) => {
    const name = r.monster ? monsterTitle(r.monster, entryOf) : hasTreasureContent(r.treasure || {}) ? treasureName(r.treasure, entryOf) : ''
    const gid = gameIdOf(r.monster || r.treasure)
    return gid && name === nameWithout(gid, r.monster ? 'creature' : 'item') && !idProblem(gid)?.pick ? '' : name // one that can't load keeps what on0km calls it
  }
  const readerFor = (c) => {
    if (!READ_ROWS.has(c.type) || (play && c.type === 'table')) return editorFor(c)
    return <ReadRow row={c} siblings={siblings} selfId={selfId} onOpen={onOpenEncounter} found={play ? found.includes(c.id) : undefined} points={play ? points[c.id] || 0 : undefined} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} />
  }
  const editorFor = (c) => {
    switch (c.type) {
      case 'monster':
        return <MonsterLine monster={c.monster} itemId={c.id} kills={kills} onKill={onKill} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} disabled={released} moduleNote={moduleNote} images={monsterImages} onChange={(m) => setItem(c, { monster: m })} onUpdate={onUpdateItem && ((fn, undo) => onUpdateItem(c.id, (x) => ({ monster: fn(x.monster) }), undo))} onRemove={() => onRemove(c.id)} onAddToTreasure={onAddLoadoutToTreasure} />
      case 'hazard':
        return <HazardLine hazard={c.monster} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} disabled={released} onChange={(h) => setItem(c, { monster: h })} onRemove={() => onRemove(c.id)} />
      case 'affliction':
        return <AfflictionLine affliction={c.monster} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} disabled={released} onChange={(a) => setItem(c, { monster: a })} onRemove={() => onRemove(c.id)} />
      case 'skill_check':
        return <SkillCheckEditor value={c.skill_check} disabled={released} siblings={siblings} onOpenEncounter={onOpenEncounter} onChange={(s) => setItem(c, { skill_check: s })} onRemove={() => onRemove(c.id)} />
      case 'markdown':
      case 'box_text':
        return (
          <MarkdownBlock
            block={c.markdown}
            box={c.type === 'box_text'}
            editing={mdEditing.has(c.id)}
            ariaLabel={c.type === 'box_text' ? 'box text' : 'section'}
            released={released}
            siblings={siblings}
            onOpenEncounter={onOpenEncounter}
            onSet={(fields) => setItem(c, { markdown: { ...c.markdown, ...fields } })}
            onEdit={() => toggleMd(c.id, true)}
            onDone={() => toggleMd(c.id, false)}
            onRemove={() => onRemove(c.id)}
          />
        )
      case 'pool':
        return <PoolHeaderEditor pool={c.pool} onChange={(p) => setItem(c, { pool: p })} onRemove={() => onRemove(c.id)} />
      case 'treasure': {
        const printed = !released && printedTwin(c)
        return (
          <>
            <TreasureLine treasure={c.treasure} creatures={creatures} play={play} disabled={released} releasedNote={releasedNotes[c.id]} onChange={(t) => setItem(c, { treasure: t })} onRemove={() => onRemove(c.id)} />
            {printed && (
              <p className="muted gear-twin" data-testid="gear-twin">
                May already be in the printed treasure.{' '}
                <button
                  type="button"
                  className="link"
                  onClick={() => {
                    onSetItem(printed.id, { treasure: { ...printed.treasure, from_creature: c.treasure.from_creature } })
                    onRemove(c.id)
                  }}
                >
                  Use that line for this creature’s gear
                </button>
              </p>
            )}
          </>
        )
      }
      case 'coin':
        return <CoinEditor coin={c.coin} onChange={(coin) => setItem(c, { coin })} onRemove={() => onRemove(c.id)} />
      case 'xp_award':
        return <XPAwardEditor award={c.xp_award} onChange={(a) => setItem(c, { xp_award: a })} onRemove={() => onRemove(c.id)} />
      case 'reward':
        return <RewardEditor reward={c.reward} onChange={(r) => setItem(c, { reward: r })} onRemove={() => onRemove(c.id)} />
      case 'resolution':
        return <ResolutionEditor resolution={c.resolution} onChange={(resolution) => setItem(c, { resolution })} onRemove={() => onRemove(c.id)} />
      case 'object':
        return <ObjectEditor object={c.object} onChange={(object) => setItem(c, { object })} onRemove={() => onRemove(c.id)} />
      case 'clue':
        if (play) return <ClueCard clue={c.clue} siblings={siblings} onOpenEncounter={onOpenEncounter} selfId={selfId} found={found.includes(c.id)} onFound={(on) => onFound(on ? [...found, c.id] : found.filter((x) => x !== c.id))} />
        return <ClueEditor clue={c.clue} siblings={siblings} chapters={chapters} chapterId={chapterId} selfId={selfId} onChange={(clue) => setItem(c, { clue })} onRemove={() => onRemove(c.id)} />
      case 'table':
        if (play)
          return (
            <TableCard table={c.table} siblings={siblings} onOpenEncounter={onOpenEncounter} gives={gives} itemId={c.id} rolls={rolled[c.id] || []} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} kills={kills} onKill={onKill} disabled={released} releasedNotes={releasedNotes}
              onRolls={(rolls) => { const next = { ...rolled }; if (rolls.length) next[c.id] = rolls; else delete next[c.id]; onRolled(next) }} />
          )
        return <TableEditor table={c.table} itemId={c.id} entryOf={entryOf} entryFailed={entryFailed} onRetry={onRetryEntries} onChange={(table) => setItem(c, { table })}
          onUpdate={onUpdateItem && ((fn, undo) => onUpdateItem(c.id, (x) => fn(x.table || {}), undo))} onRemove={() => onRemove(c.id)} />
      case 'subsystem':
        if (play)
          return <SubsystemCard subsystem={c.subsystem} siblings={siblings} onOpenEncounter={onOpenEncounter} points={points[c.id] || 0} onPoints={(n) => onPoints({ ...points, [c.id]: n })} />
        return <SubsystemEditor subsystem={c.subsystem} onChange={(subsystem) => setItem(c, { subsystem })} onRemove={() => onRemove(c.id)} />
      case 'image':
        return <ImageEditor image={c.image} disabled={released} upload={uploadImage} onChange={(image) => setItem(c, { image })} onRemove={() => onRemove(c.id)} />
      default:
        return null
    }
  }

  return (
    <div className="challenge-list" data-testid="encounter-content">
      {shown.map((c, i) => (
        <div
          key={c.id}
          id={`content-item-${c.id}`}
          className={`challenge-row${inVariant(content, c, active) && !(play && pending(c)) ? '' : ' challenge-row--off'}`}
          data-type={c.type}
          data-off-variant={inVariant(content, c, active) ? undefined : true}
          data-dragging={dragId === c.id || undefined}
          onDragOver={released ? undefined : (e) => e.preventDefault()}
          onDrop={
            released
              ? undefined
              : (e) => {
                  e.preventDefault()
                  if (dragId) onReorder(dragId, c.id)
                  setDragId(null)
                }
          }
        >
          {!released && (
            <span
              className="drag-handle"
              draggable
              role="button"
              tabIndex={0}
              aria-label="reorder: drag, or press up/down arrow"
              aria-keyshortcuts="ArrowUp ArrowDown"
              title="Drag, or focus and press ↑/↓, to reorder"
              onKeyDown={(e) => {
                if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return // leave browser/AT shortcuts alone
                const to = shown[e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1]
                if (!to) return
                e.preventDefault()
                onReorder(c.id, to.id)
                // The row's DOM node moves, which drops focus; put it back on this handle.
                requestAnimationFrame(() => document.querySelector(`#content-item-${c.id} .drag-handle`)?.focus())
              }}
              onDragStart={(e) => {
                setDragId(c.id)
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', c.id)
              }}
              onDragEnd={() => setDragId(null)}
            >
              ⠿
            </span>
          )}
          {released ? (
            <div className="challenge-body">
              {/* One box, so a row that's out of this variant has one outline round all of it. */}
              <div className="read-row">
                {readerFor(c)}
                {(!play || !inVariant(content, c, active)) && !c.treasure?.from_creature && <ReadTags variants={variants} onlyIn={c.only_in} />}
                {play && c.treasure?.from_creature && !inVariant(content, c, active) && <p className="muted">Only in {onlyInNames(c)}</p>}
                {REWARD_TYPES.has(c.type) && (!play || pending(c)) && <ReadTags outcomes={outcomesIn(content)} ifResolved={c.if_resolved} label={play ? 'Not earned: needed' : 'Earned if:'} />}
              </div>
            </div>
          ) : (
            <div className="challenge-body">
              {editorFor(c)}
              {play && !inVariant(content, c, active) && (
                <p className="muted off-variant-cue" data-testid="off-variant-cue">Only in {onlyInNames(c)}</p>
              )}
              {!play && !c.treasure?.from_creature && <RowVariants variants={variants} onlyIn={c.only_in} onChange={(only_in) => setItem(c, { only_in })} />}
              {!play && REWARD_TYPES.has(c.type) && (
                <TagChips label="earned if" prefix="Earned if:" none="always" options={outcomes} selected={c.if_resolved} onChange={(if_resolved) => setItem(c, { if_resolved })} />
              )}
              {play && REWARD_TYPES.has(c.type) && pending(c) && (
                <p className="pending-reward" data-testid="pending-reward">
                  Pending: earned if {outcomeNames(c.if_resolved) || 'an outcome'}
                </p>
              )}
            </div>
          )}
          <PageCite source={c.source} label={pageLabel(c)} disabled={released} onChange={(source) => setItem(c, { source })} />
        </div>
      ))}

      {play && off.length > 0 && (
        <p>
          <button type="button" className="link" data-testid="toggle-other-variants" aria-expanded={showOff} onClick={() => setShowOff((s) => !s)}>
            {showOff ? 'Hide other variants' : `Show other variants (${off.length})`}
          </button>
        </p>
      )}
      {!released && (
        <>
          <button type="button" className="add-challenge" data-testid="add-content" onClick={() => dialogRef.current?.showModal()}>
            + Add
          </button>
          <dialog ref={dialogRef} className="challenge-dialog" aria-label={`Add to the ${place}`}>
            <h3 className="challenge-dialog-title">Add to the {place}</h3>
            {CONTENT_SECTIONS.filter((s) => !types || s.types.some((t) => types.includes(t))).map((section) => (
              <div key={section.label} className="content-add-section">
                <span className="content-add-section-label">{section.label}</span>
                <div className="challenge-type-grid">
                  {section.types.filter((t) => (!types || types.includes(t)) && (t !== 'image' || uploadImage) && !(play && t === 'resolution')).map((t) => ( // outcomes are authored in the module
                    <button key={t} type="button" className="challenge-type" onClick={() => add(t)}>
                      {CONTENT_TYPE_LABELS[t]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
            <button type="button" className="link" onClick={() => dialogRef.current?.close()}>
              Cancel
            </button>
          </dialog>
        </>
      )}
    </div>
  )
}
