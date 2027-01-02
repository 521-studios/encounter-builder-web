import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { errorMessage, NOT_OPEN } from '../api/errors.js'
import { encounters } from '../api/encounters.js'
import { flushState, subscribeFlush, onLeave, anyHeld, anyStalled, encKey, refused, saveFailed, MERGED_LABEL, SAVE_LABEL } from '../store/store.js'
import { chapters as chaptersApi } from '../api/chapters.js'
import { settings as settingsApi } from '../api/settings.js'
import { EditionContext } from '../edition.js'
import { WithReadingPanel } from '../readingPanel.jsx'
import {
  ROOM_TYPES,
  ROOM_TYPE_LABELS,
  isCombatRoom,
  hasThreat,
  usesRoomTools,
  roomTypeLabel,
  buildInput,
  fromInput,
  reorderById,
  emptyExit,
  EXIT_KINDS,
  emptyPrecondition,
  gatedBy,
  incomingLinks,
  roomNeighbours,
  keyed,
  adoptAddedLines as adoptAddedLines_,
  CONTENT_TYPE_LABELS,
  canonicalStatus,
  activeEncounter,
  activeVariant,
  withoutResolution,
  pendingRewards,
  packagePatch,
  withRolls,
  contentMonsters,
  releasedNotes,
  customCreaturesLeftOut,
  leftOutName,
} from '../model.js'
import { resolveParty } from '../party.js'
import { usePartyTreasure, useCombatPush, receipt } from '../partyTreasure.js'
import { sees } from '../access.js'
import { config } from '../config.js'
import { naturalSort } from '../sort.js'
import { BAND_LABELS, BASE_PARTY, treasureBudget, bandLabel, bandClass } from '../pf2eRules.js'
import { treasureStanding, xpText, noXpText } from '../budget.js'
import ThreatShort from './ThreatShort.jsx'
import { formatGp } from '@521studios/pfsrd2-display'
import { useEncounterBudget } from '../useEncounterBudget.js'
import { VariantsEditor, VariantPicker } from './Variants.jsx'
import { ResolutionTicks } from './Resolutions.jsx'
import { useSkills, abilityLabel } from '../useSkills.js'
import EncounterContent from './EncounterContent.jsx'
import SkillInput from './SkillInput.jsx'
import PartyFields from './PartyFields.jsx'
import TreasureBudget from './TreasureBudget.jsx'
import EncounterPrintSheet from './EncounterPrintSheet.jsx'
import TreasurePackage from './TreasurePackage.jsx'
import RemoveButton from './RemoveButton.jsx'
import RoomView from './RoomView.jsx'
import PageCite from './PageCite.jsx'
import { uploadEncounterImage, uploadMonsterImage, monsterImageFromLink } from '../api/mapUpload.js'
import { isAnon } from '../api/anon.js'
import { isPlay, isReadOnly } from '../context.js'
import { SubsystemKinds } from './Subsystems.jsx'
import { mergeLate, same } from '../mergeLate.js'
import { mergeSaves, putAt, valueAt } from '../mergeSaves.js'
import { BASE, MERGED, carry, lineFrom } from '../revs.js'
import { addBothChanged, bothChanged, dropBothChanged, subscribeBoth } from '../bothChanged.js'
import BothChanged from './BothChanged.jsx'
import { ReadConfig, ReadEnding, ReadExits, ReadVariant } from './Reading.jsx'

const ENCOUNTER_TABS = [
  { id: 'config', label: 'Config' },
  { id: 'encounter', label: 'Encounter' },
  { id: 'exits', label: 'Exits' },
  { id: 'room', label: 'Room' },
]

// The low/on/high flag shown beside the actual treasure value in the header chip.
const TREASURE_FLAG_LABELS = { low: 'low', on: 'on budget', high: 'high' }

// 65f2k: which row the GM is typing in: its id, '' for a field of the room itself, null for neither.
const typedRow = (el) => {
  if (!el?.matches?.('input:not([type=checkbox], [type=radio]), textarea') || !el.closest('.editor')) return null
  return el.closest('[id^="content-item-"]')?.id.slice('content-item-'.length) ?? ''
}
const typingIn = () => typedRow(document.activeElement)
const rowOf = ({ path: [field, id] }) => (field === 'content' && id) || ''

// 94yz: the last opened editor of each encounter, by encKey.
const newest = new Map()

export default function EncounterEditor({ campaignId, context, encounterId, focusName = false, onClose, onSaved, onDeleted, onSaveError, onSaveOk, onOpenEncounter, onOpenChapter }) {
  const [tab, setTab] = useState('config')
  const [loadedEnc, setEnc] = useState(null) // null = loading
  const readOnly = isReadOnly(context) // 65f2k: a module shared to read locks as a released encounter does
  // fdh8c: a reader may preview a variant. It's theirs to look at, here only: nothing is saved.
  const [preview, setPreview] = useState(null)
  const enc = useMemo(() => (readOnly && preview && loadedEnc ? { ...loadedEnc, variant: preview } : loadedEnc), [readOnly, preview, loadedEnc])
  const [error, setError] = useState(null)
  const [releasing, setReleasing] = useState(false)
  const bothChanges = useSyncExternalStore(subscribeBoth, () => bothChanged(encKey(campaignId, encounterId))) // 65f2k
  const held = useRef([]) // the ones in the row being typed in, which wait until it's left
  const settleRef = useRef(null)
  useEffect(() => onLeave(() => settleRef.current?.()), []) // the tab is closing
  const [combined, setCombined] = useState(false) // the last save took in changes from somewhere else
  useEffect(() => {
    if (!combined) return
    const t = setTimeout(() => setCombined(false), 6000)
    return () => clearTimeout(t)
  }, [combined])
  const [releaseGaps, setReleaseGaps] = useState(null) // rvd4: unfinished items blocking release, or null
  const [retrying, setRetrying] = useState(false)
  // oxgu.2: a module is authored content only, so play state (status, kills,
  // release, push) shows in a run (or the no-sign-in builder). A run releases only
  // once it has a party and pushes only once it's linked to a lets-roll game.
  const play = isPlay(context)
  const partyTreasure = usePartyTreasure() && play && (context?.kind !== 'run' || Boolean(context.partyId)) // 6m14
  const combatPush = useCombatPush() && sees('lets-roll') && Boolean(context?.letsRollGameId) // we5k.2.3
  const [pushing, setPushing] = useState(false)
  const gapsRef = useRef(null) // the gaps panel — focused when it appears so keyboard/SR users land on it
  const [printing, setPrinting] = useState(false) // full-screen print/PDF sheet overlay
  // The save indicator now reflects the store's flush layer (rtd8b): edits are
  // written to the store optimistically and it owns the debounced backend write.
  const saveState = useSyncExternalStore(subscribeFlush, () => {
    const state = flushState(encKey(campaignId, encounterId))
    return ['saved', 'unstored'].includes(state) && anyHeld() ? 'unsaved' : state
  })
  const stalled = useSyncExternalStore(subscribeFlush, anyStalled) // the row that's waiting may be closed
  const [chapters, setChapters] = useState([]) // for the Chapter picker (keyboard-accessible move)
  const [chaptersLoaded, setChaptersLoaded] = useState(false) // ztiq: don't hide room tools before we know
  const [siblingEncounters, setSiblingEncounters] = useState([]) // campaign encounters, for the exit target picker
  const [siblingsLoaded, setSiblingsLoaded] = useState(false) // the picker list finished loading (so an unresolved exit is genuinely deleted, not just still-loading)
  const [campaignSettings, setCampaignSettings] = useState(null) // party inheritance base (null = loading)
  const [partyContextError, setPartyContextError] = useState(false) // chapters/settings load failed
  const [showThreat, setShowThreat] = useState(false) // fnr8: the badge toggles what its threat is made of
  const [showBudget, setShowBudget] = useState(false) // the treasure chip toggles the full budget table
  const [showRoomTools, setShowRoomTools] = useState(false) // ztiq: the GM asked for the dungeon tools on a one-off
  const focusChapter = useRef(false) // s4n3: the reveal link unmounts on click; hand focus to Chapter
  const skills = useSkills() // Perception + the character skills, for the skill-check / exit pickers

  // encRef exposes the latest working copy to the flush handlers (for the error
  // label); syncedRef is the last sidebar-visible signature we told the parent
  // about, so we only refresh the tree on real name/chapter/status changes, not
  // on every keystroke. Dirty/saving/debounce now live in the store's flush layer.
  const encRef = useRef(null)
  const killSeq = useRef({}) // per creature key: only the latest toggle may adopt or revert (we5k.2.4)
  const syncedRef = useRef({ name: null, chapter_id: null, status: null })
  encRef.current = enc
  const rowUpdate = useRef(null) // see updateContentItem
  const [lost, setLost] = useState(null) // i8je: the name; apart from error, which the next save clears
  const here = useRef(false) // this encounter is on the page
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  // A layout effect: every row edit goes through newest, so it's set before the page takes a click.
  useLayoutEffect(() => {
    if (enc) newest.set(encKey(campaignId, encounterId), rowUpdate)
  }, [campaignId, encounterId, enc !== null]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true
    chaptersApi
      .list(campaignId)
      .then((cs) => {
        if (!alive) return
        setChapters(cs)
        setChaptersLoaded(true)
      })
      // Picker falls back to Unsorted-only; also flag it so the party-inheritance
      // hint (which reads the encounter's chapter override) isn't a silent lie.
      .catch(() => alive && setPartyContextError(true))
    encounters
      .list(campaignId)
      .then((es) => {
        if (!alive) return
        setSiblingEncounters(es)
        setSiblingsLoaded(true) // only now can an unresolved exit be called "deleted"
      })
      .catch(() => {}) // load failed → stays not-loaded, so we never falsely cry "deleted"
    settingsApi
      .get(campaignId)
      .then((s) => alive && setCampaignSettings(s))
      .catch(() => {
        if (!alive) return
        setCampaignSettings({}) // inheritance falls back to app default…
        setPartyContextError(true) // …but flag it so the shown value isn't a silent lie
      })
    return () => {
      alive = false
    }
  }, [campaignId])

  useEffect(() => {
    let alive = true
    setEnc(null)
    setError(null)
    setLost(null)
    encounters
      .get(campaignId, encounterId, { fresh: true }) // 65f2k: someone else may write here too
      .then((e) => {
        if (!alive) return
        const k = keyed(e)
        setEnc(k)
        // m8z4: a room with content opens on it; the quick (no-sign-in) tool always does (fgzf).
        setTab(k.content.length || isAnon() ? 'encounter' : 'config')
        syncedRef.current = { name: e.name, chapter_id: e.chapter_id || '', status: e.status }
      })
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [campaignId, encounterId])

  const isReleased = enc?.status === 'released'
  const released = isReleased || readOnly

  // Flush any pending (debounced) edit when leaving this encounter, so the last
  // <800ms aren't lost on a quick switch or close. The store's flush layer owns
  // the coalescing/retry; a failed flush surfaces via the edit handlers'
  // onError (the app-level banner), since the inline indicator is gone.
  useEffect(() => {
    return () => {
      settleRef.current?.()
      encounters.flush(campaignId, encounterId)
    }
  }, [campaignId, encounterId])

  // Move focus to the release-gaps panel when it appears so keyboard/screen-reader
  // users land on the to-do list (it precedes the release button in the DOM).
  useEffect(() => {
    if (releaseGaps) gapsRef.current?.focus()
  }, [releaseGaps])

  // Effective party (own override → chapter → campaign → app default) and the
  // shared treasure/difficulty budget. Computed before the early returns to
  // satisfy the rules of hooks; both tolerate a still-loading (null) encounter.
  const effectiveParty = resolveParty({
    encounter: enc,
    chapter: enc ? chapters.find((c) => c.id === enc.chapter_id) || null : null,
    campaign: campaignSettings || null,
  })
  const budget = useEncounterBudget(enc || {}, effectiveParty.level, effectiveParty.size)

  // The header treasure chip shows the encounter's ACTUAL loot value with a low/on/high
  // flag against the difficulty's budget target (null target = Trivial / non-combat, so
  // no flag). The value is a "floor" while items are still loading/unpriced.
  const treasureTargetGp = isCombatRoom(budget.roomType) && !budget.threatMin && !budget.threatUnknown
    ? treasureBudget(effectiveParty.level, budget.threat, effectiveParty.size)
    : null
  const treasureIncomplete = budget.loading || budget.failedCount > 0 || budget.unpricedCount > 0 || budget.unknownCount > 0
  const treasureStand = treasureStanding(budget.cp, treasureTargetGp, treasureIncomplete)

  // dy0a: on a phone the header scrolls away (z0ql); once it's fully under the app
  // head, a thin strip (name + threat) pins there. The page scrolls as one only on
  // phones, so on desktop the window never scrolls and the strip never shows (CSS
  // hides it there too).
  const headerRef = useRef(null)
  // mysy: one + encounter just made (focusName) opens with its name selected, ready to
  // type over, as + chapter does. Reopening one, or the quick tool, doesn't take focus.
  const nameRef = useRef(null)
  const loaded = Boolean(enc)
  useEffect(() => {
    const el = nameRef.current
    if (!focusName || !loaded || !el) return
    el.focus()
    el.select()
  }, [encounterId, loaded, focusName])
  const [headerGone, setHeaderGone] = useState(false)
  // 94yz: the header's height, so the creature editor's own bar pins under it.
  useEffect(() => {
    const el = headerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--editor-head-h', `${el.getBoundingClientRect().height}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [loaded])
  useEffect(() => {
    const check = () => {
      const el = headerRef.current
      if (!el) return
      const head = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-head-h')) || 0
      setHeaderGone(el.getBoundingClientRect().bottom < head)
    }
    check() // a page already scrolled when the encounter loads
    window.addEventListener('scroll', check, { passive: true })
    window.addEventListener('resize', check)
    return () => {
      window.removeEventListener('scroll', check)
      window.removeEventListener('resize', check)
    }
  }, [enc !== null]) // eslint-disable-line react-hooks/exhaustive-deps -- re-check once the header exists

  // ztiq: latch the room tools on once this encounter has used them (see roomTools).
  useEffect(() => {
    if (enc && (chapters.length > 0 || usesRoomTools(enc))) setShowRoomTools(true)
  }, [enc, chapters])

  if (error && !enc) return <p className="error" role="alert">{error}</p>
  if (!enc) return <p>Loading encounter…</p>

  // On a successful flush the store hands back the saved record: refresh the
  // sidebar only on a real name/chapter/status change (not every keystroke), and
  // clear any lingering app-level banner for THIS encounter (id-keyed). A failed
  // flush shows the inline "Save failed" and surfaces the app banner, since the
  // editor may unmount mid-retry. These mirror the old autosave callbacks; only
  // the write mechanics moved into the store.
  const onFlushSaved = (saved) => {
    setError(null)
    onRetrySaved(saved, autosave)
  }
  const onRetrySaved = (saved, handlers = retry) => {
    if (saved[MERGED]) adoptMerge(saved, handlers)
    else adoptAddedLines(saved, handlers)
    const sig = { name: saved.name, chapter_id: saved.chapter_id || '', status: saved.status }
    const prev = syncedRef.current
    if (prev.name !== sig.name || prev.chapter_id !== sig.chapter_id || prev.status !== sig.status) {
      syncedRef.current = sig
      onSaved && onSaved(saved)
    }
    if (handlers !== undoing) onSaveOk?.(encounterId)
  }
  // gql1.8: the API adds a gear line per creature for loadout items added since the
  // last save, and the answer carries them. Take them into the working copy (where
  // the API put them: before the first pool header), or the next full-replace save
  // would delete them.
  const withAddedLines = (saved) => {
    // A line I sent and have deleted since isn't one the API added.
    const sent = new Set(encRef.current?.[BASE]?.input?.content?.map((c) => c.id))
    const content = adoptAddedLines_(encRef.current?.content || [], saved?.content?.filter((c) => !sent.has(c.id)))
    return content && { content, ...(saved[BASE] && { [BASE]: lineFrom(saved, buildInput(keyed(saved))) }) }
  }
  const adoptAddedLines = (saved, handlers) => {
    const next = withAddedLines(saved)
    if (next) patch(next, handlers)
  }
  // 65f2k: the save took in changes made somewhere else. Put them into the working copy, under
  // anything typed since it was sent. Where both changed one field, theirs shows and mine is kept
  // in the box; but the row I'm typing in stays as I have it until I leave it (settle).
  const adoptMerge = (saved, handlers) => {
    const { sent, filled, lost } = saved[MERGED]
    const now = buildInput(encRef.current)
    const body = buildInput(keyed(saved))
    const { value, lost: since } = mergeSaves(filled, carry(sent, now, filled), body)
    const clash = new Map([...held.current, ...lost, ...since].map((c) => [c.path.join('\n'), c.path]))
    const both = [...clash.values()].map((path) => ({ path, mine: valueAt(now, path), saved: valueAt(body, path) })).filter((c) => !same(c.mine, c.saved))
    const row = here.current ? typingIn() : null // closed, the focus is in some other room
    // A row they deleted can't wait on the page: my text of it goes in the box now.
    held.current = both.filter((c) => row != null && row === rowOf(c) && (!row || value.content.some((r) => r.id === row)))
    const holding = (v) => held.current.reduce((out, c) => putAt(out, c.path, valueAt(now, c.path)), v)
    // The line is what's saved, plus what waits: anything else typed since is still to be sent.
    encRef.current = { ...fromInput(encRef.current, holding(value), saved), [BASE]: lineFrom(saved, holding(body)) }
    setEnc(encRef.current)
    note(both.filter((c) => !held.current.includes(c)))
    // The gear lines the API adds itself are nobody's change.
    const had = new Set(filled.content.map((c) => c.id))
    const elsewhere = both.length > 0 || !same({ ...body, content: body.content.filter((c) => had.has(c.id) || !c.treasure?.from_creature) }, filled)
    if (elsewhere) setCombined(true)
    if (!same(value, body) || encounters.unsaved(campaignId, encounterId)) encounters.edit(campaignId, encounterId, encRef.current, handlers)
    return elsewhere
  }
  const note = (changes) => addBothChanged({ key: encKey(campaignId, encounterId), cid: campaignId, id: encounterId, name: encRef.current.name }, changes)
  // I've left the row (or the room): theirs goes on the page, and all I typed into the box.
  const settle = () => {
    const both = held.current
    if (!both.length || !encRef.current) return
    held.current = []
    const now = buildInput(encRef.current)
    const theirs = (v) => both.reduce((out, c) => putAt(out, c.path, c.saved), v)
    const line = encRef.current[BASE]
    encRef.current = { ...fromInput(encRef.current, theirs(now)), [BASE]: { ...line, input: theirs(line.input), ...(line.filled && { filled: theirs(line.filled) }) } }
    setEnc(encRef.current)
    note(both.map((c) => ({ ...c, mine: valueAt(now, c.path) })).filter((c) => !same(c.mine, c.saved)))
    if (encounters.unsaved(campaignId, encounterId)) encounters.edit(campaignId, encounterId, encRef.current, autosave)
  }
  settleRef.current = settle
  const useMine = (change) => {
    const now = buildInput(encRef.current)
    const at = valueAt(now, change.path)
    if (!same(at, change.saved) && !same(at, change.mine) && !window.confirm('This has been changed again since. Replace it with yours?')) return
    patch(fromInput(encRef.current, putAt(now, change.path, change.mine)))
    dropBothChanged(encKey(campaignId, encounterId), change)
    if (bothChanges.length === 1) focusChange(change)
  }
  const focusChange = ({ path: [field, id] }) => {
    const row = field === 'content' && id && document.getElementById(`content-item-${id}`)
    // The text, or its Edit button; never Remove, which comes first in the row.
    const el = ['textarea', '[aria-label^="edit "]', 'input, select', 'button'].map((s) => row && row.querySelector(s)).find(Boolean) || nameRef.current
    el?.focus()
  }
  // unpi: a refusal shows here and stays after the creature's editor closes, so the page's
  // banner is only for a GM who has left.
  const onFlushError = (e) => {
    setError(refused(e) ? `That wasn’t saved: ${errorMessage(e)}.` : errorMessage(e))
    if (!refused(e) || !here.current) onRetryError(e)
  }
  const onRetryError = (e) => {
    onSaveError && onSaveError(`encounter “${encRef.current?.name || 'Untitled encounter'}”`, encounterId, e)
  }

  // Optimistic edit: update local state (instant render) and mirror the working
  // copy into the store, which debounces the backend write. rtd8b's forward-
  // compatible seam — when the editor goes store-first, `patch` becomes edit()
  // over the store's record with no local enc.
  // It merges into encRef, not this render's enc: an async caller (a room image
  // upload resolving seconds later) would otherwise revert edits made meanwhile.
  const autosave = { onSaved: onFlushSaved, onError: onFlushError }
  const retry = { onSaved: (saved) => onRetrySaved(saved), onError: onRetryError } // see saveFirst
  const undoing = { onSaved: (saved) => onRetrySaved(saved, undoing), onError: onFlushError } // 94yz: a refused change was lost, so the banner stays too
  const patch = (fields, handlers = autosave) => {
    if (readOnly) return
    // Deleting the row that waits: it's theirs that goes, or it would come back as my edit of it.
    if (fields.content && held.current.some((c) => rowOf(c) && !fields.content.some((r) => r.id === rowOf(c)))) settle()
    const next = { ...encRef.current, ...fields }
    encRef.current = next
    setEnc(next)
    encounters.edit(campaignId, encounterId, next, handlers)
  }
  const content = enc.content || []
  // A room with no monster/hazard/affliction item has no combat difficulty to show —
  // suppress the "Trivial 1" band and fall back to the room-type label.
  const hasChallenges = (withRolls(enc).content || []).some((c) => c.type === 'monster' || c.type === 'hazard' || c.type === 'affliction')
  const combat = isCombatRoom(budget.roomType) && hasChallenges
  const rated = hasThreat(budget.roomType) && hasChallenges // 0gok: a hazard or haunt room has a threat too
  const status = canonicalStatus(enc.status)
  // hvqsb: what the push sends: the active variant's creatures, rolled ones too. With none, the API refuses it.
  const canPush = combatPush && isCombatRoom(budget.roomType) && contentMonsters(activeEncounter(withRolls(enc))).length > 0 && (status === 'prepared' || status === 'executing')
  const moduleNote = context?.kind === 'run'
    ? `This changes the module, so every run of it gets the change.${canPush && enc.combat_push ? ' Press “Update lets-roll” to send it to the fight.' : ''}`
    : undefined
  // ztiq: a one-off encounter (no chapters in the campaign, no dungeon field in use)
  // shows only what it needs; the room tools appear once chapters exist or on request.
  // Once shown they stay for this encounter (latched below), so clearing the last
  // exit or repeat doesn't yank the field out from under the GM. Until chapters load
  // (or if they fail to) we show them rather than pop them in later.
  const roomToolsNow = chapters.length > 0 || usesRoomTools(enc) || partyContextError
  const roomTools = showRoomTools || roomToolsNow || !chaptersLoaded
  const tabs = roomTools ? ENCOUNTER_TABS : ENCOUNTER_TABS.filter((t) => t.id !== 'exits' && t.id !== 'room')

  // The single ordered "Encounter" content list (every item type). Adding takes a
  // ready-built item so EncounterContent owns its id; all edits persist via patch.
  // From encRef, not this render's content: two calls in one handler (gql1.8's
  // "use that line": set one row, remove another) must both land.
  const liveContent = () => encRef.current?.content || []
  // 94yz: change a row as it is now; true if it's there to change. A change can finish after
  // this encounter closed, or was opened again: then the newest editor of it takes the change,
  // because that one has the latest edits. fn also gets the rows on the page (content), and
  // answers { lost: its name } when a table's creature it changes is gone (i8je).
  rowUpdate.current = (id, fn, undo) => {
    const row = liveContent().find((c) => c.id === id)
    if (released || !row) return false
    const fields = fn(row, content)
    if (fields.lost) {
      if (!undo && here.current) setLost(fields.lost)
      else if (!undo) onSaveError?.(`${fields.lost} on a table in encounter “${enc.name || 'Untitled encounter'}”`, encounterId)
      return false
    }
    patch({ content: liveContent().map((c) => (c.id === id ? { ...c, ...fields } : c)) }, undo ? undoing : autosave)
    return true
  }
  const changeRow = (...args) => (newest.get(encKey(campaignId, encounterId)) || rowUpdate).current(...args)
  // For Monster Lab: resolves once the change is saved.
  const updateContentItem = async (...args) => {
    if (changeRow(...args)) await encounters.whenSaved(campaignId, encounterId)
  }
  // was: the row the edit was made from. If the page has moved on since, only what the edit
  // changed goes in (cs7c).
  const setContentItem = (id, fields, was) =>
    changeRow(id, (now, onPage) => (was && !onPage.includes(was) ? mergeLate(was, { ...was, ...fields }, now) : fields))
  const addContentItem = (item) => patch({ content: [...liveContent(), item] })
  // n4ol: removing an outcome also untags its rewards and clears a tick of it.
  const removeContentItem = (id) => patch(withoutResolution(enc, liveContent(), id))
  const reorderContent = (fromId, toId) => patch({ content: reorderById(content, fromId, toId) })

  // Exits: the room's connectivity edges. Each targets another encounter (a soft
  // reference) or an external destination named by label. Empty rows drop on save.
  const exits = enc.exits || []
  // Sibling encounters for the exit-destination picker — natural-sorted (A1, A2,
  // A3, A10, A25 — not lexical/creation order), matching the sidebar + rollup.
  const exitTargets = naturalSort(
    siblingEncounters.filter((e) => String(e.id) !== String(encounterId)), // not self
    (e) => e.name || '',
  )
  const setExit = (i, fields) =>
    patch({ exits: exits.map((e, j) => (j === i ? { ...e, ...fields } : e)) })
  const addExit = () => patch({ exits: [...exits, emptyExit()] })
  const removeExit = (i) => patch({ exits: exits.filter((_, j) => j !== i) })
  // d886 preconditions: encounters this one waits on (authoring only, no enforcement).
  const preconditions = enc.preconditions || []
  const setPrecondition = (i, fields) =>
    patch({ preconditions: preconditions.map((p, j) => (j === i ? { ...p, ...fields } : p)) })
  const addPrecondition = () => patch({ preconditions: [...preconditions, emptyPrecondition()] })
  const removePrecondition = (i) => patch({ preconditions: preconditions.filter((_, j) => j !== i) })
  const gates = gatedBy(preconditions, siblingEncounters)
  // Rooms whose exits point AT this encounter; "connect" adds the reciprocal exit here
  // (making the passage two-way).
  const incoming = incomingLinks(encounterId, siblingEncounters, exits)
  const connectIncoming = (sourceId) => patch({ exits: [...exits, { ...emptyExit(), to_encounter_id: sourceId }] })

  // Release and push save explicitly. If that save fails, the edit goes back to autosave,
  // so it's retried and still counts as unsaved (byy2). The retry leaves the error up: the
  // edit may land, but nothing was released or pushed.
  // 65f2k: false when there are changes from somewhere else the GM hasn't seen yet, or has yet to
  // choose between: what goes out has to be what they saw. Otherwise the copy that was saved, with
  // any gear lines the API added.
  async function saveFirst(rec, doing) {
    const stop = () => {
      setError(`Not ${doing}: this was also changed somewhere else. Check it, then try again.`)
      return false
    }
    if (bothChanged(encKey(campaignId, encounterId)).length) {
      patch({})
      return stop()
    }
    try {
      const saved = await encounters.update(campaignId, encounterId, buildInput(rec), { from: rec })
      const typed = encRef.current !== rec
      if (saved[MERGED]) {
        if (adoptMerge(saved, autosave)) return stop()
      } else {
        encRef.current = { ...encRef.current, ...withAddedLines(saved) }
        setEnc(encRef.current)
      }
      return typed ? rec : encRef.current
    } catch (e) {
      patch({}, retry)
      throw e
    }
  }

  // Release hands the loot to the party: it saves current edits first (so the
  // released encounter matches what the GM sees), then flips it to released —
  // after which the editor renders read-only.
  // force skips the draft→done completeness gate (rvd4). The first click confirms;
  // if the API reports unfinished items (422), we surface them and let the GM either
  // fix each or "Release anyway" (which calls this again with force=true, no re-confirm).
  async function release(force = false) {
    settle()
    if (!force && !window.confirm('Release this encounter to the party? It becomes read-only.')) return
    encounters.cancel(campaignId, encounterId) // drop the pending debounced flush; we save explicitly here
    setReleasing(true)
    setError(null)
    setReleaseGaps(null)
    try {
      if (!(await saveFirst(encRef.current, 'released'))) return
      const result = await encounters.release(campaignId, encounterId, { force })
      setEnc(keyed(result))
      onSaved && onSaved(result)
    } catch (e) {
      // 422 = unfinished content: show the gaps instead of a raw error.
      if (e && e.status === 422 && Array.isArray(e.body?.incomplete)) {
        setReleaseGaps(e.body.incomplete)
        setTab('encounter')
      } else {
        setError(errorMessage(e))
      }
    } finally {
      setReleasing(false)
    }
  }

  // Retry re-pushes a released encounter's loot after a failed push (6m14). The
  // API re-sends the same client_ulid, so a push that actually landed isn't doubled.
  async function retryPush() {
    setRetrying(true)
    setError(null)
    try {
      const result = await encounters.retryRelease(campaignId, encounterId)
      setEnc(keyed(result))
      onSaved && onSaved(result)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setRetrying(false)
    }
  }

  // we5k.2.4: the GM marks one creature killed or alive. Kills aren't part of the
  // autosaved PUT (the API keeps them apart so a save never clobbers a lets-roll
  // report), so save pending edits first (a just-added monster must exist on the
  // server), then adopt only the returned kills.
  // The toggle flips at once (optimistic) and reverts if the save or the post fails.
  async function markKill(key, killed) {
    const id = encRef.current?.id
    const setKill = (k) => {
      if (!encRef.current || encRef.current.id !== id) return // the GM opened another encounter meanwhile
      const kills = { ...encRef.current.kills }
      if (k) kills[key] = k
      else delete kills[key]
      encRef.current = { ...encRef.current, kills }
      setEnc(encRef.current)
    }
    const seq = (killSeq.current[key] || 0) + 1
    killSeq.current[key] = seq
    const latest = () => killSeq.current[key] === seq
    const before = encRef.current?.kills?.[key]
    setError(null)
    setKill({ ...before, killed, notSent: false })
    try {
      await encounters.flush(campaignId, encounterId)
      if (flushState(encKey(campaignId, encounterId)) === 'error') {
        if (latest()) setKill(before) // "Save failed" is already showing
        return
      }
      const result = await encounters.markKill(campaignId, encounterId, key, killed)
      // ribnv: saved here, but Let's Roll didn't get it; KillToggles says so.
      if (latest()) setKill(result.lets_roll_kill === 'failed' ? { ...result.kills?.[key], notSent: true } : result.kills?.[key])
    } catch (e) {
      if (!latest()) return // a newer toggle owns this creature now
      setKill(before)
      if (encRef.current?.id === id) setError(errorMessage(e))
    }
  }

  // we5k.2.3: push the monsters into the campaign's lets-roll game. Save current
  // edits first (lets-roll gets what the GM sees), then push. The API moves the
  // encounter to executing; adopt its result so a later autosave doesn't send the
  // old status. Re-pushing syncs later edits (lets-roll upserts by encounter id).
  async function pushCombat() {
    settle()
    encounters.cancel(campaignId, encounterId) // drop the pending flush; save explicitly
    setPushing(true)
    setError(null)
    try {
      const sent = await saveFirst(encRef.current, 'sent to the fight')
      if (!sent) return
      const result = await encounters.pushCombat(campaignId, encounterId)
      syncedRef.current = { name: result.name, chapter_id: result.chapter_id || '', status: result.status }
      if (encRef.current === sent) {
        encRef.current = keyed(result)
        setEnc(encRef.current)
      } else {
        // The GM kept editing during the push: keep those edits and take only the
        // server-owned fields. patch re-arms the autosave with the new status, so the
        // flush queued mid-push (still saying prepared) can't revert it.
        patch({ status: result.status, combat_push: result.combat_push })
      }
      onSaved && onSaved(result)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setPushing(false)
    }
  }

  // Jump the GM to an unfinished item: switch to the Encounter tab, scroll it into
  // view, and flash it. Switching tabs may need a render+paint before the row exists,
  // so wait two animation frames (after React commits + paints) rather than guess a
  // timeout — and no-op safely if the row still isn't there.
  function jumpToGap(itemId) {
    setTab('encounter')
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = document.getElementById(`content-item-${itemId}`)
        if (!el) return
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
        el.classList.remove('content-flash')
        void el.offsetWidth // restart the animation if it's already flashed
        el.classList.add('content-flash')
      }),
    )
  }

  const saveLabel = saveState === 'saved' && combined ? MERGED_LABEL : { ...SAVE_LABEL, unsaved: stalled ? 'Unsaved: Monster Lab isn’t answering' : 'Unsaved changes…' }[saveState]

  async function del() {
    if (!window.confirm(`Delete encounter "${enc.name || 'Untitled encounter'}"? This can't be undone.`)) return
    const edited = flushState(encKey(campaignId, encounterId)) !== 'saved'
    try {
      // Drop the pending flush (the encounter is going away) and let a save already
      // in flight land first, or its PUT can reach the API after the DELETE (h1dc).
      await encounters.cancel(campaignId, encounterId)
      await encounters.remove(campaignId, encounterId)
      rowUpdate.current = () => false // nothing left to change
      onDeleted && onDeleted()
    } catch (e) {
      setError(errorMessage(e))
      if (edited) patch({}, retry) // the encounter stays, so the edit dropped above does too
    }
  }

  // Party level/size: on Config when signed in; on the Encounter tab in the quick tool (fgzf).
  const partyFields = (
    <PartyFields
      value={{ party_level: enc.party_level ?? null, party_size: enc.party_size ?? null }}
      inherited={resolveParty({
        // Layers below the encounter: its chapter, then campaign settings.
        chapter: chapters.find((c) => c.id === enc.chapter_id) || null,
        campaign: campaignSettings || null,
      })}
      inheritedError={partyContextError}
      onChange={(next) => patch({ party_level: next.party_level, party_size: next.party_size })}
    />
  )

  // ilm8: Delete lives at the bottom of Config, away from Close.
  const deleteZone = (
    <p className="delete-zone">
      <button type="button" className="link danger" aria-label={`Delete ${enc.name || 'Untitled encounter'}`} onClick={del}>Delete encounter</button>
    </p>
  )

  return (
    <EditionContext.Provider value={campaignSettings?.edition || null}>
    <WithReadingPanel>
    <section
      className="editor"
      onBlur={(e) => {
        // On to another field of the same row, it's still being typed in.
        if (held.current.length && typedRow(e.relatedTarget) !== rowOf(held.current[0])) settle()
      }}
    >
      <SubsystemKinds />
      {/* Shared skill picker options (Perception + character skills), referenced by the
          skill-check and exit skill inputs via list="skill-options". */}
      <datalist id="skill-options">
        {skills.map((s) => (
          <option key={s.name} value={s.name}>
            {s.name}
            {s.ability ? ` (${abilityLabel(s.ability)})` : ''}
          </option>
        ))}
      </datalist>
      {headerGone && (
        <button
          type="button"
          className="editor-strip"
          data-testid="editor-strip"
          onClick={() => {
            const smooth = !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
            headerRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
            // The strip unmounts as the header returns; land focus in it, not on <body>.
            headerRef.current?.querySelector('.title-input')?.focus({ preventScroll: true })
          }}
        >
          <span className="editor-strip-name">{enc.name || 'Untitled encounter'}</span>
          {rated && (
            <span className={bandClass(budget)}><ThreatShort band={budget} /></span>
          )}
          <span className="sr-only">: back to the encounter header</span>
        </button>
      )}
      {/* Title + tabs pin together as one sticky header; only the active panel scrolls. */}
      <div className="editor-header" ref={headerRef}>
        <div className="editor-head">
          {released ? <h2 className="title-input read-title" tabIndex={-1}>{enc.name || 'Untitled encounter'}</h2> : (
            <input
              ref={nameRef}
              className="title-input"
              aria-label="encounter name"
              value={enc.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          )}
          <PageCite source={enc.source} label="encounter" disabled={released} onChange={(source) => patch({ source })} />
          {gates.length > 0 && (
            <span className="gated-badge" data-testid="gated-badge">
              Gated: after{' '}
              {gates.map((g, i) => (
                <span key={g.id}>
                  {i > 0 && ', '}
                  <button type="button" className="link" title={g.note || undefined} onClick={() => onOpenEncounter?.(g.id)}>
                    {g.name}
                  </button>
                </span>
              ))}
            </span>
          )}
          {rated ? (
            <>
              <button
                type="button"
                className={`${bandClass(budget)} threat-toggle`}
                data-testid="difficulty-badge"
                aria-expanded={showThreat}
                aria-controls={showThreat ? 'threat-why' : undefined}
                onClick={() => setShowThreat((s) => !s)}
              >
                {bandLabel(budget)}, party level {effectiveParty.level}
                <span aria-hidden="true">{showThreat ? ' ▴' : ' ▾'}</span>
              </button>
              {!combat && <span className="room-type" data-testid="room-type-label">{roomTypeLabel(budget.roomType)} room</span>}
            </>
          ) : isCombatRoom(budget.roomType) ? null /* egmm: nothing to fight, no badge */ : (
            <span className="difficulty-badge difficulty-badge--noncombat" data-testid="difficulty-badge">
              {roomTypeLabel(budget.roomType)}
            </span>
          )}
          {/* gql1.3: the book's threat, beside EB's band when they differ, or alone
              where EB computes none (social, chase). Never fed into XP. */}
          {enc.printed_threat && enc.printed_threat !== (rated && !budget.threatMin && !budget.threatUnknown ? budget.threat : null) && (
            <span className={`difficulty-badge difficulty-badge--${enc.printed_threat}`} data-testid="printed-threat">
              Book: {BAND_LABELS[enc.printed_threat]}
            </span>
          )}
          <button
            type="button"
            className="budget-chip"
            data-testid="treasure-chip"
            aria-expanded={showBudget}
            title={
              treasureTargetGp == null
                ? `Treasure in this encounter: ${formatGp(budget.cp)}${treasureStand.floor ? ' (floor)' : ''}${rated && !combat ? `, no target for ${roomTypeLabel(budget.roomType).toLowerCase()} rooms` : ''} — click for the full table`
                : `Treasure in this encounter: ${formatGp(budget.cp)}${treasureStand.floor ? ' (floor)' : ''} vs ${BAND_LABELS[budget.threat]} target ${formatGp(treasureTargetGp * 100)} — click for the full table`
            }
            onClick={() => setShowBudget((s) => !s)}
          >
            Treasure:{' '}
            {budget.cp === 0 && !treasureIncomplete ? (
              // No loot added yet (or an intentionally empty room): show a neutral dash,
              // NOT "0 gp low" — under-budget is the normal top-down building state, and
              // the click-through table still spells out the shortfall.
              '—'
            ) : (
              <>
                <span data-testid="treasure-actual">{formatGp(budget.cp)}</span>
                {treasureStand.floor && budget.cp > 0 ? ' (floor)' : ''}
                {treasureStand.verdict && (
                  <span className={`budget-flag budget-flag--${treasureStand.verdict}`} data-testid="treasure-flag">
                    {' '}
                    {TREASURE_FLAG_LABELS[treasureStand.verdict]}
                  </span>
                )}
              </>
            )}
          </button>
          {isReleased ? (
            <span className="status">released</span>
          ) : !play ? null : (
            // we5k.2.1 lifecycle; persists on change like every other field.
            // Non-combat rooms go prepared → complete, so executing is only
            // offered for a combat room (or kept if it's already there).
            <select
              className="status-select"
              aria-label="encounter status"
              data-testid="encounter-status"
              value={status}
              onChange={(e) => patch({ status: e.target.value })}
            >
              <option value="prepared">Prepared</option>
              {(combat || status === 'executing') && <option value="executing">Executing</option>}
              <option value="complete">Complete</option>
              <option value="skipped">Skipped</option>
              {!['prepared', 'executing', 'complete', 'skipped'].includes(status) && <option value={status}>{status}</option>}
            </select>
          )}
          {/* z0ql: Print and Close wrap as one, so Close never sits alone on a line. */}
          <span className="head-actions">
            <button type="button" className="link" onClick={() => setPrinting(true)}>Print / PDF</button>
            <button type="button" className="link" onClick={onClose}>Close</button>
          </span>
        </div>

        {rated && showThreat && (
          <ul id="threat-why" className="threat-why muted" data-testid="threat-why">
            <li>{xpText(budget.xp, budget.unrated)} for {effectiveParty.size} PCs at level {effectiveParty.level}</li>
            {budget.unrated > 0 && !released && <li>Pick Simple or Complex on {budget.unrated > 1 ? 'each' : 'the'} hazard to count its XP</li>}
            {budget.unknownCount > 0 && !budget.loading && <li>{budget.unknownCount} row{budget.unknownCount > 1 ? 's have' : ' has'} no readable level</li>}
            {bandLabel(budget.canonical) !== bandLabel(budget) && <li>{bandLabel(budget.canonical)} at {BASE_PARTY} PCs (book standard)</li>}
            {budget.noXpRows > 0 && <li>{noXpText(budget.noXpRows)}</li>}
            {enc.printed_threat && <li>The book prints {BAND_LABELS[enc.printed_threat]}</li>}
          </ul>
        )}
        {isReleased && <p className="muted">Released — read-only.</p>}
        {play && released && <ReadEnding enc={enc} xp={budget.xp} totalXp={budget.totalXp} siblings={siblingEncounters} onOpen={onOpenEncounter} />}
        {play && !released && status !== 'prepared' && <ResolutionTicks enc={enc} xp={budget.xp} totalXp={budget.totalXp} onChange={(resolutions) => patch({ resolutions })} siblings={siblingEncounters} onOpenEncounter={onOpenEncounter} />}
        {released && enc.closeout_notes && <p className="pre-line" data-testid="closeout-notes"><span className="muted">Close-out notes:</span> {enc.closeout_notes}</p>}
        {!released && (status === 'complete' || status === 'skipped') && (
          <label className="field closeout-notes">
            <span>Close-out notes</span>
            <textarea
              aria-label="close-out notes"
              placeholder="Optional: how it went, what the party skipped or took…"
              value={enc.closeout_notes || ''}
              onChange={(e) => patch({ closeout_notes: e.target.value })}
            />
          </label>
        )}
        {partyTreasure && !released && (status === 'complete' || status === 'skipped') && (
          <TreasurePackage
            content={activeEncounter(withRolls(enc)).content}
            entryOf={budget.entryOf}
            kills={activeEncounter(withRolls(enc)).kills}
            pending={pendingRewards(withRolls(enc))}
            onChange={(rows) => patch(packagePatch(enc, rows))}
            onRelease={() => release()}
            releasing={releasing}
            saving={saveState === 'saving'}
          />
        )}
        {isReleased && partyTreasure && <ReleaseReceipt push={enc.release_push} onRetry={retryPush} retrying={retrying} />}
        {enc.combat_push && (
          <p className="muted combat-push" data-testid="combat-push">
            In lets-roll as encounter #{enc.combat_push.lets_roll_encounter_id}
            {config.letsRollUrl && sees('lets-roll') && (
              <>
                {' · '}
                <a href={`${config.letsRollUrl.replace(/\/$/, '')}/games/${context?.letsRollGameId}`} target="_blank" rel="noreferrer">
                  open the game
                </a>
              </>
            )}
            {enc.combat_push.kept?.length > 0 &&
              ` · lets-roll kept ${enc.combat_push.kept.length} removed ${enc.combat_push.kept.length === 1 ? 'monster' : 'monsters'} that already took damage or were killed`}
          </p>
        )}
        {error && error !== NOT_OPEN && <p className="error" role="alert">{error}</p>} {/* the page's notice says that one */}
        <BothChanged
          changes={bothChanges}
          enc={enc}
          entryOf={budget.entryOf}
          chapters={chapters}
          rooms={siblingEncounters}
          onUseMine={released ? null : useMine}
          onKeepOther={(shown) => {
            focusChange(shown[0])
            shown.forEach((c) => dropBothChanged(encKey(campaignId, encounterId), c))
          }}
        />
        {lost && (
          <p className="error" role="alert">
            {lost} was removed from its table before your last change to it was saved, so that change is lost.{' '}
            <button type="button" className="link" onClick={() => setLost(null)}>Dismiss</button>
          </p>
        )}

        {releaseGaps && (
          <div
            className="release-gaps"
            role="group"
            aria-label="Unfinished items blocking release"
            tabIndex={-1}
            ref={gapsRef}
            data-testid="release-gaps"
          >
            <p className="release-gaps-head">
              This encounter has unfinished items — finish them, or release anyway.
            </p>
            <ul className="release-gaps-list">
              {releaseGaps.map((g) => (
                <li key={g.item_id}>
                  <button type="button" className="link" onClick={() => jumpToGap(g.item_id)}>
                    {CONTENT_TYPE_LABELS[g.type] || g.type}
                  </button>
                  {' — missing '}
                  {g.missing.join(', ')}
                </li>
              ))}
            </ul>
            <div className="release-gaps-actions">
              {/* Fixing is the primary path (boxed); the override stays discoverable
                  but subordinate (link). */}
              <button type="button" onClick={() => setReleaseGaps(null)}>
                Keep editing
              </button>
              <button type="button" className="link" onClick={() => release(true)} disabled={releasing || saveState === 'saving'}>
                Release anyway
              </button>
            </div>
          </div>
        )}

        <div className="editor-tabrow">
          <div className="tabs" role="tablist" aria-label="Encounter sections">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                id={`enctab-${t.id}`}
                aria-controls={`encpanel-${t.id}`}
                aria-selected={tab === t.id}
                className={`tab${tab === t.id ? ' tab--active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          {!released && (
            <div className="editor-release">
              <span
                className={`save-state${saveFailed(saveState) ? ' save-state--error' : ''}`}
                data-testid="save-state"
                aria-live="polite"
              >
                {saveLabel}
              </span>
              {canPush && (
                <button data-testid="push-combat" onClick={pushCombat} disabled={pushing || saveState === 'saving'}>
                  {pushing ? 'Sending…' : enc.combat_push ? 'Update lets-roll' : 'Run in lets-roll'}
                </button>
              )}
              {canPush && <LeftOutOfPush enc={enc} />}
            </div>
          )}
        </div>
      </div>

      <div className="tab-panel">
        {tab === 'config' && released && (
          <div role="tabpanel" id="encpanel-config" aria-labelledby="enctab-config">
            <ReadConfig enc={enc} chapter={chapters.find((c) => c.id === enc.chapter_id)} roomTools={roomTools} party={effectiveParty} partyError={partyContextError} rooms={siblingsLoaded ? siblingEncounters : undefined} onOpen={onOpenEncounter} />
            {!readOnly && deleteZone}
          </div>
        )}

        {tab === 'config' && !released && (
          <div role="tabpanel" id="encpanel-config" aria-labelledby="enctab-config">
            {roomTools && (
              <>
              <label className="field">
                <span>Chapter</span>
                <select
                  aria-label="chapter"
                  ref={(el) => { if (el && focusChapter.current) { focusChapter.current = false; el.focus() } }}
                  value={chapters.some((c) => c.id === enc.chapter_id) ? enc.chapter_id : ''}
                  onChange={(e) => patch({ chapter_id: e.target.value })}
                >
                  <option value="">Unsorted</option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>

              <label className="field">
                <span>Room type</span>
                <select
                  aria-label="room type"
                  value={enc.room_type || 'combat'}
                  onChange={(e) => patch({ room_type: e.target.value })}
                >
                  {ROOM_TYPES.map((t) => (
                    <option key={t} value={t}>{ROOM_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </label>

              <fieldset className="preconditions">
                <legend>Preconditions</legend>
                <p className="muted">
                  This encounter happens only after another one (A25's mist after the A11 haunt is
                  defeated). Put what the module says in the note. Nothing is enforced.
                </p>
                {preconditions.map((p, i) => (
                  <div className="precondition" data-testid="precondition" key={p._key}>
                    <select
                      aria-label="precondition encounter"
                      value={p.after_encounter_id || ''}
                      onChange={(e) => setPrecondition(i, { after_encounter_id: e.target.value })}
                    >
                      <option value="">— Pick an encounter —</option>
                      {exitTargets.map((t) => (
                        <option key={t.id} value={t.id}>{t.name || 'Untitled'}</option>
                      ))}
                      {p.after_encounter_id && !exitTargets.some((t) => String(t.id) === String(p.after_encounter_id)) && (
                        <option value={p.after_encounter_id}>{siblingsLoaded ? '(deleted encounter)' : 'Linked encounter…'}</option>
                      )}
                    </select>
                    <input
                      className="precondition-note"
                      aria-label="precondition note"
                      placeholder="Note (e.g. after A11 is destroyed)"
                      value={p.note || ''}
                      onChange={(e) => setPrecondition(i, { note: e.target.value })}
                    />
                    <RemoveButton label="precondition" onRemove={() => removePrecondition(i)} />
                  </div>
                ))}
                <button type="button" className="add-precondition" onClick={addPrecondition}>
                  + precondition
                </button>
              </fieldset>

              <label className="field">
                <span>Repeats</span>
                <input
                  aria-label="repeats"
                  placeholder="e.g. once per night"
                  value={enc.repeats || ''}
                  onChange={(e) => patch({ repeats: e.target.value })}
                />
              </label>
              </>
            )}

            <label className="field">
              <span>Printed threat</span>
              <select aria-label="printed threat" value={enc.printed_threat || ''} onChange={(e) => patch({ printed_threat: e.target.value })}>
                <option value="">—</option>
                {Object.entries(BAND_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>{label}</option>
                ))}
              </select>
            </label>

            <VariantsEditor enc={enc} patch={patch} />

            {!isAnon() && partyFields}
            <label className="field">
              <span>Notes</span>
              <textarea value={enc.notes || ''} onChange={(e) => patch({ notes: e.target.value })} />
            </label>
            {!roomTools && (
              <p>
                <button type="button" className="link" data-testid="show-room-tools" onClick={() => { focusChapter.current = true; setShowRoomTools(true) }}>
                  Room tools: chapter, room type, exits, map, preconditions
                </button>
              </p>
            )}
            {deleteZone}
          </div>
        )}

        {tab === 'encounter' && (
          <div role="tabpanel" id="encpanel-encounter" aria-labelledby="enctab-encounter">
            {isAnon() && partyFields}
            {released && play ? <ReadVariant enc={enc} /> : <VariantPicker enc={enc} play={play} onPick={released ? setPreview : (variant) => patch({ variant })} />}
            {showBudget && (
              <TreasureBudget budget={budget} partyLevel={effectiveParty.level} partySize={effectiveParty.size} hasChallenges={hasChallenges} />
            )}
            <EncounterContent
              content={content}
              selfId={enc.id}
              chapters={chapters}
              chapterId={enc.chapter_id}
              found={enc.found || []}
              onFound={(found) => patch({ found })}
              rolled={enc.rolled || {}}
              onRolled={(rolled) => patch({ rolled })}
              points={enc.points || {}}
              onPoints={(points) => patch({ points })}
              entryOf={budget.entryOf}
              entryFailed={budget.failedOf}
              onRetryEntries={budget.onRetry}
              released={released}
              releasedNotes={isReleased ? releasedNotes(enc) : undefined}
              siblings={siblingEncounters}
              onOpenEncounter={onOpenEncounter}
              onSetItem={setContentItem}
              onUpdateItem={updateContentItem}
              moduleNote={moduleNote}
              onAdd={addContentItem}
              onRemove={removeContentItem}
              onReorder={reorderContent}
              kills={enc.kills}
              onKill={status === 'prepared' || !play ? undefined : markKill}
              play={play}
              variants={enc.variants}
              active={activeVariant(enc)}
              ticked={enc.resolutions}
              uploadImage={isAnon() ? undefined : (file) => uploadEncounterImage(campaignId, encounterId, file)}
              monsterImages={isAnon() ? undefined : { fromFile: (file) => uploadMonsterImage(campaignId, encounterId, file), fromLink: (link) => monsterImageFromLink(campaignId, encounterId, link) }}
            />
          </div>
        )}


        {tab === 'exits' && (
          <div role="tabpanel" id="encpanel-exits" aria-labelledby="enctab-exits">
            {released ? <ReadExits exits={exits} incoming={incoming} rooms={siblingsLoaded ? siblingEncounters : undefined} onOpen={onOpenEncounter} /> : (
              <fieldset>
                <legend>Exits</legend>
                <p className="muted">
                  Where this room connects — the dungeon map graph. Link to another encounter,
                  or name an external exit (Exterior, stairs up).
                </p>
                {exits.map((ex, i) => (
                  <div className="exit" data-testid="exit" key={ex._key}>
                    <select
                      className="exit-target"
                      aria-label="exit target"
                      value={ex.to_encounter_id || ''}
                      onChange={(e) => setExit(i, { to_encounter_id: e.target.value })}
                    >
                      <option value="">— External —</option>
                      {exitTargets.map((t) => (
                        <option key={t.id} value={t.id}>{t.name || 'Untitled'}</option>
                      ))}
                      {/* An id not in the picker is either a since-deleted encounter (shown
                          honestly as broken so the GM can re-point it) OR the picker just hasn't
                          loaded yet — in which case show a neutral placeholder, never a false
                          "(deleted encounter)" that makes a valid saved link look lost. */}
                      {ex.to_encounter_id && !exitTargets.some((t) => String(t.id) === String(ex.to_encounter_id)) && (
                        <option value={ex.to_encounter_id}>{siblingsLoaded ? '(deleted encounter)' : 'Linked encounter…'}</option>
                      )}
                    </select>
                    <input
                      className="exit-label"
                      aria-label="exit label"
                      placeholder={ex.to_encounter_id ? 'Passage (optional)' : 'Destination (e.g. Exterior)'}
                      value={ex.label || ''}
                      onChange={(e) => setExit(i, { label: e.target.value })}
                    />
                    <select
                      className="exit-kind"
                      aria-label="exit kind"
                      value={ex.kind || ''}
                      onChange={(e) => setExit(i, { kind: e.target.value })}
                    >
                      {EXIT_KINDS.map(([k, name]) => (
                        <option key={k} value={k}>{name}</option>
                      ))}
                    </select>
                    <label className="exit-secret">
                      <input
                        type="checkbox"
                        aria-label="secret door"
                        checked={!!ex.secret}
                        onChange={(e) => setExit(i, { secret: e.target.checked })}
                      />{' '}
                      Secret
                    </label>
                    <SkillInput
                      className="exit-skill"
                      aria-label="exit skill check"
                      placeholder="Skill (optional)"
                      value={ex.skill}
                      onChange={(v) => setExit(i, { skill: v })}
                    />
                    <input
                      className="exit-dc"
                      type="number"
                      min="0"
                      aria-label="exit DC"
                      placeholder="DC"
                      value={ex.dc || ''}
                      onChange={(e) => setExit(i, { dc: Number(e.target.value) })}
                    />
                    <RemoveButton label="exit" onRemove={() => removeExit(i)} />
                  </div>
                ))}
                <button type="button" className="add-exit" onClick={addExit}>
                  + exit
                </button>

                {incoming.length > 0 && (
                  <div className="exits-incoming" data-testid="exits-incoming">
                    <span className="field-label">Incoming</span>
                    {incoming.map((inc) => (
                      <div className="exit-incoming" key={inc.id}>
                        <span className="grow">
                          {inc.name} → here{inc.label ? ` (${inc.label})` : ''}
                        </span>
                        {inc.connected ? (
                          <span className="muted">two-way ✓</span>
                        ) : (
                          <button type="button" className="link" onClick={() => connectIncoming(inc.id)}>
                            connect
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
          </div>
        )}
        {tab === 'room' && (
          <div role="tabpanel" id="encpanel-room" aria-labelledby="enctab-room">
            <RoomView
              campaignId={campaignId}
              enc={enc}
              chapter={chapters.find((c) => c.id === enc.chapter_id) || null}
              released={released}
              onChange={patch}
              neighbours={roomNeighbours(encounterId, exits, siblingEncounters)}
              onOpenEncounter={onOpenEncounter}
              onOpenChapter={onOpenChapter}
            />
          </div>
        )}
      </div>

      {printing && (
        <EncounterPrintSheet
          enc={enc}
          budget={budget}
          effectiveParty={effectiveParty}
          siblings={siblingEncounters}
          onClose={() => setPrinting(false)}
        />
      )}
    </section>
    </WithReadingPanel>
    </EditionContext.Provider>
  )
}

// The party-treasure receipt on a released encounter, with Retry when the push
// failed or was never recorded (6m14).
function ReleaseReceipt({ push, onRetry, retrying }) {
  const { sent, text } = receipt(push)
  return (
    <p className={sent ? 'muted' : 'error'} data-testid="release-receipt">
      {text}{' '}
      {!sent && (
        <button type="button" onClick={onRetry} disabled={retrying}>
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
      )}
    </p>
  )
}

// gql1.7: lets-roll refuses a custom creature without a name and HP (and with it the
// whole push), so the push leaves those out. Say which, before the GM sends.
export function LeftOutOfPush({ enc }) {
  const left = customCreaturesLeftOut(withRolls(enc))
  if (!left.length) return null
  return (
    <span className="muted push-left-out" data-testid="push-left-out">
      Not sent to lets-roll until it has a name and HP: {left.map(leftOutName).join(', ')}
    </span>
  )
}
