import { useEffect, useState, useCallback, useRef } from 'react'
import { errorMessage } from '../api/errors.js'
import { encounters as encountersApi } from '../api/encounters.js'
import { chapters as chaptersApi } from '../api/chapters.js'
import { groupEncountersByChapter, nextChapterOrder, ensureUnsortedGroup, UNSORTED } from '../chapters.js'
import { toEncounterInput, canonicalStatus, statusRollup, isDone, emptyContentItem } from '../model.js'
import { isAnon } from '../api/anon.js'
import { noteLost } from '../store/store.js'

// The sidebar chapter tree: chapters (in order) each expand to their encounters
// (natural-sorted). Direct manipulation — click a chapter's NAME to open its
// detail (rename/delete/party live there); the ▸ caret is the only expand toggle.
// "+ encounter" / "+ chapter" create an untitled record and open it immediately.
// Chapterless/dangling encounters render under a synthetic "Unsorted" group.
// play=false (a module) hides the progress rollup: a module has no play state.
export default function ChapterTree({ campaignId, play = true, onEdit, onEditChapter, reloadKey, selectedId, openChapterId, readOnly = false }) {
  const [chapters, setChapters] = useState(null) // null = loading
  const [encounters, setEncounters] = useState([])
  const [error, setError] = useState(null)
  // Chapter ids that are collapsed. null until the first load of a campaign, which
  // collapses every chapter but the open encounter's (7cks); chapters created later
  // and Unsorted start open.
  const [collapsed, setCollapsed] = useState(null)
  // The current group: the open chapter, else the open encounter's (Unsorted when it
  // has no chapter or a deleted one, matching groupEncountersByChapter) (7cks).
  const currentOf = (chs, encs) => {
    if (openChapterId) return openChapterId
    const enc = encs.find((e) => e.id === selectedId)
    if (!enc) return null
    return chs.some((c) => c.id === enc.chapter_id) ? enc.chapter_id : UNSORTED
  }
  const currentRef = useRef(currentOf)
  currentRef.current = currentOf
  const [busy, setBusy] = useState(false) // a create/move is in flight
  const [dragOverKey, setDragOverKey] = useState(null) // group being dragged over
  const dragEnc = useRef(null) // the encounter currently being dragged
  // Monotonic token: only the newest load may commit, so a slow fetch for a
  // previous campaign can't overwrite a newer one on a rapid campaign switch.
  const loadToken = useRef(0)

  const load = useCallback(async () => {
    const mine = ++loadToken.current
    setError(null)
    try {
      const [chs, encs] = await Promise.all([
        chaptersApi.list(campaignId),
        encountersApi.list(campaignId),
      ])
      if (mine !== loadToken.current) return // superseded by a newer load
      setChapters(chs)
      setEncounters(encs)
      const current = currentRef.current(chs, encs)
      // A lone chapter starts open: collapsing it would only hide the rooms.
      setCollapsed((prev) => prev ?? new Set(chs.length > 1 ? chs.map((c) => c.id).filter((id) => id !== current) : []))
    } catch (e) {
      if (mine !== loadToken.current) return
      setError(errorMessage(e))
    }
  }, [campaignId])

  // Blank to the loading state only when the campaign changes (a different tree). A
  // reloadKey bump (any save) refetches IN PLACE — the current tree stays on screen and
  // is swapped on success, so an unrelated save doesn't flash the whole sidebar.
  useEffect(() => {
    setChapters(null)
    setCollapsed(null)
  }, [campaignId])
  // When the current chapter changes (open a room or chapter, or move the open room),
  // expand it. Only on a change, so a GM can still collapse it.
  const current = currentOf(chapters || [], encounters)
  useEffect(() => {
    if (current) setCollapsed((prev) => (prev?.has(current) ? new Set([...prev].filter((id) => id !== current)) : prev))
  }, [current])
  useEffect(() => {
    load()
  }, [load, reloadKey])

  // Create-and-open: make an untitled record, then open its detail so it's named
  // there (the API requires a non-empty name, hence the placeholder).
  async function addEncounter(chapterId) {
    setBusy(true)
    try {
      const input = { name: 'Untitled encounter', currency: {} }
      if (chapterId) input.chapter_id = chapterId
      if (isAnon()) input.content = [emptyContentItem('monster')] // quick tool: creature search open (fgzf)
      const enc = await encountersApi.create(campaignId, input)
      await load()
      // mysy: open it with its name ready to type over, as + chapter does. Not in the
      // quick tool, where the new row's creature search keeps focus (fgzf).
      onEdit({ ...enc, fresh: !isAnon() })
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function addChapter() {
    setBusy(true)
    try {
      const ch = await chaptersApi.create(campaignId, {
        name: 'Untitled chapter',
        order: nextChapterOrder(chapters || []),
      })
      await load()
      onEditChapter(ch)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  // Move an encounter to another chapter (or Unsorted, chapterId=''). PUT replaces
  // the resource, so send the whole encounter with the new chapter_id. `busy`
  // disables interactions during the in-flight PUT so a fast double-pick can't race.
  async function moveEncounter(enc, chapterId) {
    setBusy(true)
    try {
      const saved = await encountersApi.update(campaignId, enc.id, { ...toEncounterInput(enc), chapter_id: chapterId }, { from: enc })
      noteLost(campaignId, saved)
      await load()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const toggle = (id) =>
    setCollapsed((prev) => {
      const next = new Set(prev || [])
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  if (error) return <p className="error" role="alert">Could not load chapters: {error}</p>
  if (chapters === null) return <p>Loading…</p>

  // Always render an Unsorted group so it's a drop target even when empty.
  const grouped = groupEncountersByChapter(chapters, encounters)
  const groups = readOnly ? grouped : ensureUnsortedGroup(grouped)

  return (
    <section className="chapters" data-testid="chapter-tree">
      {groups.map((g) => {
        const key = g.chapter ? g.chapter.id : UNSORTED
        const isOpen = !collapsed?.has(key)
        const chapterId = g.chapter ? g.chapter.id : '' // '' = Unsorted
        return (
          <div
            key={key}
            className={`chapter-group${dragOverKey === key ? ' drag-over' : ''}`}
            data-testid="chapter-group"
            data-chapter-id={chapterId}
            onDragOver={(ev) => {
              if (!dragEnc.current) return
              ev.preventDefault() // allow the drop
              if (dragOverKey !== key) setDragOverKey(key)
            }}
            onDrop={(ev) => {
              ev.preventDefault()
              const enc = dragEnc.current
              setDragOverKey(null)
              // Skip only a true no-op (dropped on its own group). Dropping an
              // encounter with a dangling chapter_id (deleted chapter → shown in
              // Unsorted) onto Unsorted does fire a move to '' — a beneficial
              // normalization that clears the dead id.
              if (enc && (enc.chapter_id || '') !== chapterId) moveEncounter(enc, chapterId)
            }}
          >
            <div className="chapter-head">
              <button
                className="chapter-caret-btn"
                aria-expanded={isOpen}
                aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${g.chapter ? g.chapter.name : 'Unsorted'}`}
                aria-describedby={play && g.encounters.length > 0 ? `rollup-${key}` : undefined}
                onClick={() => toggle(key)}
              >
                <span className="chapter-caret" aria-hidden="true">{isOpen ? '▾' : '▸'}</span>
              </button>
              {g.chapter ? (
                <button
                  className="chapter-name"
                  aria-label={`Open chapter ${g.chapter.name}`}
                  onClick={() => onEditChapter(g.chapter)}
                >
                  {g.chapter.name}
                </button>
              ) : (
                <span className="chapter-name chapter-name--unsorted">Unsorted</span>
              )}
              {/* Progress rollup (we5k.2.1): always visible, even collapsed. */}
              {play && g.encounters.length > 0 && (
                <span className="chapter-rollup" id={`rollup-${key}`} data-testid="chapter-rollup">
                  {[
                    `${g.encounters.filter((e) => isDone(e.status)).length}/${g.encounters.length} done`,
                    ...statusRollup(g.encounters).map(([s, n]) => `${n} ${s}`),
                  ].join(' · ')}
                </span>
              )}
            </div>
            {isOpen && (
              <div className="chapter-body">
                {g.encounters.length === 0 && (
                  <p className="muted drop-hint">{readOnly ? 'No encounters here' : 'Drop an encounter here'}</p>
                )}
                <ul className="encounter-list">
                  {g.encounters.map((e) => (
                    <li
                      key={e.id}
                      className="encounter-row"
                      // Released encounters are read-only, so not draggable.
                      draggable={e.status !== 'released' && !busy && !readOnly}
                      onDragStart={() => {
                        dragEnc.current = e
                      }}
                      onDragEnd={() => {
                        dragEnc.current = null
                        setDragOverKey(null)
                      }}
                    >
                      <button
                        className={e.id === selectedId ? 'encounter selected' : 'encounter'}
                        aria-pressed={e.id === selectedId}
                        onClick={() => onEdit(e)}
                      >
                        {e.name}
                        {/* 0vby: Prepared is the default; only a status that says something shows. */}
                        {canonicalStatus(e.status) !== 'prepared' && (
                          <span className={`status status--${canonicalStatus(e.status)}`}>{canonicalStatus(e.status)}</span>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
                {g.chapter && !readOnly && (
                  <button
                    type="button"
                    className="link add-encounter"
                    disabled={busy}
                    onClick={() => addEncounter(g.chapter.id)}
                  >
                    + encounter
                  </button>
                )}
              </div>
            )}
          </div>
        )
      })}
      {/* Always-present bottom controls: add an unsorted encounter, or a chapter.
          This is the only add-encounter path when there are no chapters yet. */}
      {!readOnly && <div className="tree-actions">
        <button type="button" className="link add-encounter" data-testid="new-encounter" disabled={busy} onClick={() => addEncounter(null)}>
          + encounter
        </button>
        <button type="button" className="link add-chapter" data-testid="add-chapter" disabled={busy} onClick={addChapter}>
          + chapter
        </button>
      </div>}
    </section>
  )
}
