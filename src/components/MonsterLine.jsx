import { useContext, useEffect, useId, useRef, useState } from 'react'
import { CreatureSearch, LabCreatureSearch, Markdown } from '@521studios/pfsrd2-display'
import { EditionContext, useEditionSearch } from '../edition.js'
import { pfsrd2 } from '../api/pfsrd2.js'
import { monsterLab, labRefError } from '../api/monsterlab.js'
import { errorMessage } from '../api/errors.js'
import { isAnon } from '../api/anon.js'
import { idsOf } from '../ids.js'
import { gameIdOf, isCustomRef, creatureText, customBlockEmpty, emptyLoadoutItem, monsterTitle } from '../model.js'
import CustomBlockEditor, { WriteOwn } from './CustomBlockEditor.jsx'
import { creatureHeader, rowName, fromMonsterLab, namedInLab } from '../creatureHeader.js'
import MonsterView from './MonsterView.jsx'
import RemoveButton from './RemoveButton.jsx'
import MonsterImage from './MonsterImage.jsx'
import CreatureCard, { pendingTitle, EntryPending } from './CreatureCard.jsx'
import { MONSTER_LAB } from './AppMenu.jsx'
import { sees } from '../access.js'
import { labGap, onlyTyped, roadMapLevel, roadMapRecord } from '../labBase.js'
import { withFields } from '../labSession.js'
import { ROAD_MAPS } from '@521studios/monster-lab/roadmaps'
import { overridesOf } from '../instanceOverrides.js'
import LoadoutView from './LoadoutView.jsx'
import ItemAbilities from './ItemAbilities.jsx'

// One monster row. Before a monster is chosen, a pfsrd2 search picker fills the ref.
// Once chosen it reads like the book's creature stat header — name (+count), CREATURE
// level, source book + page, Perception-based initiative — via the shared CreatureCard.
// kills/onKill (we5k.2.4): once the encounter is past prepared, each creature of the
// line gets a "killed" toggle, keyed "<itemId>:<n>" like the lets-roll push.
// onUpdate(fn) (94yz): changes the row as it is by then, and resolves once that's saved.
// With it the stat block opens in Monster Lab's editor. moduleNote: in a run, what the editor
// says about the change going to the module.
// images (evzz): { fromFile, fromLink }, where a picture can be stored.
export default function MonsterLine({ monster, itemId, entryOf, entryFailed, onRetry, disabled, moduleNote, kills, onKill, images, onChange, onUpdate, onRemove }) {
  const [equipment, setEquipment] = useState({ open: false }) // at: the row to go to, asked for from the editor
  // 6rxs.4: the card's button opens the editor on its template search; Done puts the card back.
  const [adding, setAdding] = useState(false) // 'template' or 'edit' (6rxs.6): the editor is on its way
  const [refused, setRefused] = useState(null) // the road map whose creature the server refused
  const [building, setBuilding] = useState(false) // 6rxs.6: the Lab is making the road map's creature
  const [editing, setEditing] = useState(false) // the editor is open, by either button
  const [added, setAdded] = useState(false) // Done just closed it: the button takes the focus back
  const putBack = useRef(null)
  const open = useRef(false) // now, for a save that answers later
  open.current = Boolean(adding || editing)
  const noteId = useId()
  const set = (fields) => onChange({ ...monster, ...fields })
  const gameId = gameIdOf(monster)

  // jxr8: a custom creature (a stat block in ref.json, no catalog id) is chosen too.
  if (!gameId && !monster.ref?.json) {
    return (
      <div className="line monster-line">
        {disabled ? (
          // Released/read-only: the library CreatureSearch has no `disabled`
          // passthrough, so render an inert placeholder instead of a live picker
          // (an interactive one would let a viewer mutate a read-only encounter).
          <span className="picked grow muted">— no monster</span>
        ) : (
          <MonsterPicker onPick={(ref) => set({ ref })} />
        )}
        {!disabled && <RemoveButton label="monster" onRemove={onRemove} />}
      </div>
    )
  }

  const entry = entryOf ? entryOf(gameId) : null
  // A templated monster carries its resolved creature in ref.json — the line reads
  // from that snapshot (name here, everything else via creatureHeader) instead of the
  // base entry, which gameIdsInEncounter never prefetches for a derived ref.
  const snapshot = monster.ref?.json || null
  const custom = isCustomRef(monster.ref)
  const hdr = creatureHeader(entry, monster)
  const pending = entry == null && snapshot == null
  const failed = pending && Boolean(entryFailed?.(gameId))
  // jvbn: a Monster Lab creature cites the Lab (and its base, when loaded), not a book.
  const source = fromMonsterLab(monster.ref) && (!monster.lab_record || namedInLab(monster.ref))
    ? ['Monster Lab creature', monster.ref?.base && entry?.name && `based on ${entry.name}${labCite(entry)}`].filter(Boolean).join(', ')
    : hdr.source
  const bookName = rowName(entry?.name || snapshot?.name || snapshot?.stat_block?.name || '', monster) // syys: Lab's name, or templates + book name
  // hzg8: GM overrides with no slot in the creature data show as lines; an initiative
  // override replaces the Perception-based line.
  const ov = overridesOf(monster.ref) || {}
  const pronouns = String(ov.pronouns ?? '').trim()
  const alignment = String(ov.alignment ?? '').trim()
  const initOverride = String(ov.initiative ?? '').trim()

  // evzz: a random table's rows take none, and there `images` is undefined.
  const picture = (images || monster.image) && (
    <MonsterImage
      image={monster.image}
      name={monster.nickname?.trim() || bookName || 'this creature'}
      {...(disabled ? {} : images)}
      onChange={(image) => set({ image })}
    />
  )

  const gap = custom ? labGap(monster) : null // why it can't open in the Lab
  const addTemplate = onUpdate && !gap && !pending && !adding && !editing && (({ open, setOpen }) => (
    <span className="add-template">
      <button
        type="button"
        aria-label={`Add a template to ${monster.nickname?.trim() || bookName}`}
        aria-describedby={moduleNote ? noteId : undefined}
        autoFocus={added}
        onClick={() => {
          putBack.current = () => setOpen(open)
          setAdded(false)
          setAdding('template')
          setOpen(true)
        }}
      >
        Add a template
      </button>
      {moduleNote && <span id={noteId} className="muted">changes the module</span>}
    </span>
  ))

  const view = (hideText) => (
    <MonsterView
      hideText={hideText}
      monster={monster}
      onChange={onChange}
      disabled={disabled}
      onUpdate={onUpdate}
      moduleNote={moduleNote}
      start={adding || undefined}
      onEditing={(open) => {
        setEditing(open)
        if (!open) return
        setAdding(false)
        setAdded(false)
      }}
      onTaken={() => setAdding(false)}
      onDone={() => {
        setAdded(true)
        putBack.current()
      }}
      onOpenGear={(at, add) => {
        if (add) onChange({ ...monster, loadout: [...(monster.loadout || []), emptyLoadoutItem()] })
        setEquipment({ open: true, at: add ? (monster.loadout || []).length : at })
      }}
    />
  )
  // 6rxs.5: a creature changed in the Lab has only the Lab, or a typed change would drop its record.
  const fields = !monster.lab_record && !adding && !editing

  return (
    <CreatureCard
      entity={monster}
      controls={(card) => <>{addTemplate && addTemplate(card)}{picture}</>}
      onHidden={() => setAdding(false)}
      bookName={bookName}
      fallbackTitle={pending ? pendingTitle('creature', failed) : gameId || 'custom creature'}
      label="monster"
      disabled={disabled}
      onChange={onChange}
      onRemove={onRemove}
      levelNode={
        hdr.level != null && (
          <span className="monster-header-level" data-testid="monster-header-level">CREATURE {hdr.level}</span>
        )
      }
      lines={
        <>
          {source && <div className="monster-header-source">{source}</div>}
          {(pronouns || alignment) && (
            <div className="monster-header-identity" data-testid="monster-header-identity">
              {[pronouns, alignment].filter(Boolean).join(' · ')}
            </div>
          )}
          {(initOverride || hdr.initiative) && (
            <div className={`monster-header-init${initOverride ? ' overridden' : ''}`} data-testid="monster-header-init">
              Initiative {initOverride || hdr.initiative}
            </div>
          )}
          {disabled && picture}
          {pending && <EntryPending gameId={gameId} what={monster.nickname?.trim() || 'creature'} failed={failed} onRetry={onRetry} onPick={disabled ? undefined : () => set({ ref: { game_id: '' } })} />}
          <Equipment loadout={monster.loadout || []} disabled={disabled} state={equipment} setState={setEquipment} onChange={(loadout) => onChange({ ...monster, loadout })} />
          {onKill && <KillToggles name={monsterTitle(monster, entryOf)} itemId={itemId} count={monster.count} kills={kills} disabled={disabled} onKill={onKill} />}
        </>
      }
      startOpen={custom && customBlockEmpty(snapshot, 'monster')}
      statView={
        custom ? (
          <CustomBlockEditor kind="monster" json={snapshot} disabled={disabled} fields={fields} busy={building} note={onUpdate && !disabled && gap && (
            <LabGap {...gap} json={snapshot} refused={refused} onFocused={() => setRefused(null)} onBuilding={setBuilding} onBuilt={(fields, key) => {
              const { ref, adjustment } = monster
              // The save's own error shows. If the server refuses it, the row goes back.
              // Later, as the editor puts a change of its own back too, to the refused creature.
              onUpdate((row) => withFields(row, fields)).catch(() => setTimeout(() => {
                const at = document.activeElement
                if (open.current && (at === document.body || at.closest('.lab'))) setRefused(key) // this row's editor is about to go
                setAdding(false)
                onUpdate((row) => withFields(row, { ref, ...(adjustment !== undefined && { adjustment }) }), true).catch(() => {})
              }))
              putBack.current = () => {} // Done leaves the card open
              setAdding('edit')
            }} />
          )} onChange={(json) => set({ ref: { ...monster.ref, json } })}>
            {/* The library block needs a whole creature (a pasted one); until then the fields and the text are the view. */}
            {(writing) => (snapshot.stat_block?.statistics ? view(writing) : !writing && creatureText(snapshot) && <Markdown text={creatureText(snapshot)} />)}
          </CustomBlockEditor>
        ) : (
          view()
        )
      }
      footer={<ItemAbilities loadout={monster.loadout} />}
    />
  )
}

// " (Bestiary pg. 131)", the wording lets-roll and the rules reference use for a Lab
// creature's base.
function labCite(entry) {
  const src = (entry?.sources || entry?.stat_block?.sources || [])[0]
  return src?.name ? ` (${src.name}${src.page != null ? ` pg.\u00a0${src.page}` : ''})` : ''
}

// The published-monster search, or (h1hn.20.5) a Monster Lab tab whose pick keeps the
// creature's /ref as the row's ref: a copy, budgeted by its block's level.
function MonsterPicker({ onPick }) {
  const search = useEditionSearch(pfsrd2.suggestMonsters) // fe1z: the module's edition first
  const [source, setSource] = useState('published')
  const [labState, setLabState] = useState(null) // null | 'loading' | an error message
  // Only the latest pick lands: a slower /ref for an earlier click, or one that returns
  // after "write your own" or a tab switch, is dropped.
  const latest = useRef(0)
  const choose = (s) => {
    latest.current++
    setLabState(null)
    setSource(s)
  }
  const pickLab = async (c) => {
    const n = ++latest.current
    setLabState('loading')
    try {
      const ref = await monsterLab.ref(c.id)
      if (n === latest.current) onPick(ref)
    } catch (err) {
      if (n === latest.current) setLabState(labRefError(err, c.name))
    }
  }
  return (
    <div className="monster-search grow">
      {sees('monster-lab') && <div className="LabCreatureSearch__tabs" role="group" aria-label="Where from">
        {[['published', 'Published'], ['lab', 'Monster Lab']].map(([s, label]) => (
          <button key={s} type="button" className="LabCreatureSearch__tab" aria-pressed={source === s} data-testid={`monster-source-${s}`} onClick={() => choose(s)}>
            {label}
          </button>
        ))}
      </div>}
      {source === 'published' ? (
        <CreatureSearch
          search={search}
          suggestTraits={pfsrd2.suggestMonsterTraits}
          levelFilter
          onSelect={(m) => onPick(idsOf(m))}
          placeholder="search a monster…"
        />
      ) : (
        <>
          <LabCreatureSearch search={monsterLab.search} signedIn={!isAnon()} community levelFilter onSelect={pickLab} autoFocus />
          {labState && (
            <div className="muted" role={labState === 'loading' ? 'status' : 'alert'} data-testid="lab-pick-state">
              {labState === 'loading' ? 'Loading…' : labState}
            </div>
          )}
        </>
      )}
      <WriteOwn
        kind="monster"
        onPick={(ref) => {
          latest.current++
          onPick(ref)
        }}
      />
    </div>
  )
}

// gql1.8: what each creature of the line carries. EB adds a treasure line per
// creature (from_creature set) when an item is added here, so gear reaches the loot
// without a separate step; the GM can still delete or exclude any of those lines.
// state.at (94yz): a loadout row to go to, -1 for one that isn't in the list (a printed item).
function Equipment({ loadout, disabled, state, setState, onChange }) {
  const { open, at } = state
  const box = useRef(null)
  useEffect(() => {
    if (at === undefined) return
    const row = box.current?.querySelectorAll('.loadout-line')[at] || box.current?.querySelector('.loadout-actions')
    row?.scrollIntoView?.({ block: 'center' })
    row?.querySelector('input, button')?.focus({ preventScroll: true })
  }, [state]) // eslint-disable-line react-hooks/exhaustive-deps -- each ask is a new state
  const n = loadout.filter(gameIdOf).length
  if (disabled && !n) return null
  return (
    <div className="monster-equipment" ref={box}>
      <button type="button" className="link" aria-expanded={open} onClick={() => setState({ open: !open })}>
        {open ? 'hide equipment' : `equipment${n ? ` (${n})` : ''}`}
      </button>
      {open && <LoadoutView loadout={loadout} disabled={disabled} onChange={onChange} />}
    </div>
  )
}

const listOf = new Intl.ListFormat('en-GB') // en-GB: no comma before "and"

export function KillToggles({ name, itemId, count, kills, disabled, onKill }) {
  const n = Math.min(100, Math.max(1, Math.floor(Number(count)) || 1)) // a sane cap: one toggle per creature
  const keys = Array.from({ length: n }, (_, i) => `${itemId}:${i + 1}`)
  if (disabled) return <KillText keys={keys} kills={kills} />
  // One line for the whole row: "#1, #3 and #4 down", "#1 down and #2 back up".
  const notSent = [[true, 'down'], [false, 'back up']].flatMap(([killed, way]) => {
    const who = keys.flatMap((k, i) => (kills?.[k]?.notSent && !!kills[k].killed === killed ? [n > 1 ? `#${i + 1}` : name] : []))
    return who.length ? [`${listOf.format(who)} ${way}`] : []
  })
  return (
    <div className="monster-kills" data-testid="monster-kills">
      {keys.map((key, i) => (
        <label key={key}>
          <input
            type="checkbox"
            aria-label={n > 1 ? `${name} #${i + 1} killed` : `${name} killed`} // contains the visible text (label-in-name)
            checked={!!kills?.[key]?.killed}
            onChange={(e) => onKill(key, e.target.checked)}
          />{' '}
          {n > 1 ? `#${i + 1} killed` : 'killed'}
        </label>
      ))}
      <div role="status" className="kill-not-sent">
        {notSent.length > 0 && <p>{`Saved here, but Let's Roll didn't get it. Mark ${notSent.join(' and ')} there too.`}</p>}
      </div>
    </div>
  )
}

// fdh8c: for someone who can only read.
function KillText({ keys, kills }) {
  const down = keys.flatMap((k, i) => (kills?.[k]?.killed ? [`#${i + 1}`] : []))
  return (
    <p className="read-kills" data-testid="monster-kills">
      {keys.length === 1 ? (down.length ? 'Killed' : 'Not killed') : (
        <><span className="muted">Killed:</span> {down.length === keys.length ? `all ${keys.length}` : `${down.length ? listOf.format(down) : 'none'} of ${keys.length}`}</>
      )}
    </p>
  )
}

// 6rxs.5: what a homebrew creature lacks for the Lab's editor. Information, not an error.
// json: the row's block. onBuilt(fields): it was started from a road map, see RoadMapStart.
function LabGap({ missing, tooBig, json, ...start }) {
  if (tooBig) return <p className="muted" data-testid="lab-gap">This stat block is too big to add templates to.</p>
  const paste = !sees('monster-lab') ? 'Paste one here.' : <>Paste one here, or <a href={MONSTER_LAB} target="_blank" rel="noopener noreferrer">build it in Monster Lab</a> and pick it from the Monster Lab tab.</>
  return (
    <div className="lab-gap" data-testid="lab-gap">
      <p className="muted">
        To add templates, this creature needs a whole stat block. Missing: {missing.slice(0, 3).join(', ')}
        {missing.length > 3 && ' and more'}.
      </p>
      {!onlyTyped(json) ? <p className="muted">{paste}</p>
        : missing.includes('name') || !roadMapLevel(json) ? <p className="muted">Give it a name and a level from −1 to 24 to fill in the rest from a road map, or paste one here.</p>
          : <RoadMapStart json={json} {...start} />}
    </div>
  )
}

// 6rxs.6: fills in the rest of a creature from one of GM Core's road maps, at the row's level. The Lab works
// it out, and onBuilt gets the row's new fields, which the editor then opens on. refused: takes the focus back.
function RoadMapStart({ json, refused, onFocused, onBuilding, onBuilt }) {
  const edition = useContext(EditionContext)
  const [busy, setBusy] = useState(null) // the road map pressed
  const [error, setError] = useState(null)
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    if (refused) onFocused() // once, not each time it's shown
    return () => {
      alive.current = false
      onBuilding(false)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const level = String(json.stat_block.creature_type.level).replace('-', '−')
  const build = async (key) => {
    if (busy) return
    setBusy(key)
    setError(null)
    onBuilding(true)
    try {
      const record = roadMapRecord(json, key, edition)
      const made = await monsterLab.replay(record)
      if (made.replay !== 'done' || !made.json) throw new Error(made.replay_error || 'Monster Lab didn’t finish it')
      if (alive.current) onBuilt({ ref: { json: made.json }, adjustment: 'none', lab_record: record }, key)
    } catch (e) {
      if (!alive.current) return
      setBusy(null)
      onBuilding(false)
      setError(errorMessage(e))
    }
  }
  return (
    <div className="road-maps" role="group" aria-label={`Start from a road map at level ${level}`}>
      <p className="muted">Paste one here, or fill in the rest from a road map at level {level}. You can change every number after.</p>
      <ul>
        {ROAD_MAPS.map(([key, name, line]) => (
          <li key={key}>
            {/* The pressed one isn't disabled, or it would drop the focus (40s65). */}
            <button type="button" disabled={Boolean(busy) && busy !== key} aria-disabled={busy === key || undefined} autoFocus={key === refused} onClick={() => build(key)}>
              <b>{name}</b> <small>{line}</small>
            </button>
          </li>
        ))}
      </ul>
      <p role="status" className="muted">{busy && 'Building…'}</p>
      {error && <p className="error" role="alert">Couldn’t start from that road map: {error}</p>}
    </div>
  )
}
