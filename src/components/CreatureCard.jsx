import { useContext, useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { ReadingPanel } from '../readingPanel.jsx'
import RemoveButton from './RemoveButton.jsx'
import { idProblem } from '../entryIds.js'

// The picked-state card shared by monster / hazard / affliction lines. The title is
// the creature's book name by default (just shown, not editable clutter); an "edit"
// link in the lower-left reveals a name field where the title sits; the count sits
// beside it, always shown (5tr6).
// A custom name becomes the title and the book name drops to a line above the
// source. Count > 1 shows as "(N)" in the title. The name doubles as the stat-block
// toggle (caret). Delete is the standard × in the upper-right corner.
// The caller supplies the type-specific `levelNode`, `lines` (source/init/loading),
// `controls` (beside the count; may be a function of the card's { open, setOpen }) and `statView` (the expanded stat block); `footer` shows under it, expanded or not.
// A picked line whose catalog entry hasn't arrived: the title says so in words (never
// the raw game_id), and a failed fetch says which id failed, muted, with a retry. onPick: back to
// the search, for an id that could mean two entries (entryIds.js); none when the row can't change.
export function pendingTitle(noun, failed) {
  return failed ? `Couldn't load this ${noun}` : `Loading ${noun}…`
}
export function EntryPending({ gameId, what, failed, onRetry, onPick }) {
  if (!failed) return null
  const problem = idProblem(gameId)
  if (problem) return (
    <div className="muted monster-header-loading" data-testid="entry-unclear">
      {problem.text[0].toUpperCase() + problem.text.slice(1)}
      {problem.pick && onPick && <>{' '}<button type="button" className="link" aria-label={`Pick ${what} again`} onClick={onPick}>Pick it again</button></>}
    </div>
  )
  return (
    <div className="muted monster-header-loading" data-testid="entry-failed">
      <span className="entry-failed-id">{gameId}</span>
      {onRetry && (
        <>
          {' '}
          <button type="button" className="link" aria-label={`Retry loading ${what}`} onClick={onRetry}>Retry</button>
        </>
      )}
    </div>
  )
}

// startOpen: a just-written custom block opens on its fields (gql1.7).
export default function CreatureCard({ entity, bookName, fallbackTitle, label, disabled, onChange, onRemove, levelNode, lines, controls, statView, footer, startOpen = false, onHidden }) {
  const [inlineOpen, setInlineOpen] = useState(startOpen)
  const [editing, setEditing] = useState(false)
  const [countText, setCountText] = useState(null) // what's typed in the count box, while it's being typed
  // 6i52: on a wide screen the block reads in the panel beside the encounter, one at a time.
  const panel = useContext(ReadingPanel)
  const id = useId()
  const showBlock = panel ? panel.open === id : inlineOpen
  const toggle = () => (panel ? panel.setOpen((o) => (o === id ? null : id)) : setInlineOpen((s) => !s))
  const setOpen = (on) => (panel ? panel.setOpen((o) => (on ? id : o === id ? null : o)) : setInlineOpen(on))
  useEffect(() => {
    if (!showBlock) onHidden?.()
  }, [showBlock]) // eslint-disable-line react-hooks/exhaustive-deps
  const setPanelOpen = panel?.setOpen
  useEffect(() => {
    if (startOpen) setPanelOpen?.(id)
  }, [startOpen, setPanelOpen, id])
  const set = (fields) => onChange({ ...entity, ...fields })
  const count = entity.count || 1
  const nick = (entity.nickname || '').trim()
  // `bookName` is the resolved creature name (empty while the entry loads). Only call the
  // name custom once we have a real book name to compare against — otherwise a monster
  // with a nickname would flash its game_id as a "real name" line during loading.
  const custom = nick && bookName && nick !== bookName
  const title = nick || bookName || fallbackTitle

  return (
    <div className={`creature-card${panel && showBlock ? ' reading' : ''}`}>
      {!disabled && <RemoveButton className="remove-x-abs" label={label} onRemove={onRemove} />}
      <div className="monster-header" data-testid={`${label}-header`}>
        <div className="monster-header-top">
          {editing && !disabled ? (
            <>
              <input
                className="monster-name-input"
                aria-label={`${label} name`}
                value={entity.nickname || ''}
                placeholder={bookName}
                autoFocus
                onChange={(e) => set({ nickname: e.target.value })}
              />
              {/* f3vv: an ally, bystander or delivered disease stays on the page but out of XP and threat. */}
              <label className="monster-noxp">
                <input type="checkbox" checked={Boolean(entity.no_xp)} onChange={(e) => set({ no_xp: e.target.checked || undefined })} />
                No XP
              </label>
            </>
          ) : (
            <button
              type="button"
              className="monster-header-name monster-expand"
              aria-expanded={showBlock}
              aria-label={`${showBlock ? 'hide' : 'show'} stat block for ${title}`}
              onClick={toggle}
            >
              <span className="chapter-caret" aria-hidden="true">{showBlock ? '▾' : '▸'}</span>{'\u00a0'}{title}
              {count > 1 ? `\u00a0(${count})` : ''}{/* jvbn: the count never wraps alone */}
            </button>
          )}
          {/* The tag and the level wrap together, under the name on a phone. */}
          <span className="monster-header-meta">
            {entity.no_xp && !editing && <span className="muted monster-noxp-tag">no XP</span>}
            {levelNode}
          </span>
        </div>
        {custom && <div className="monster-header-realname">{bookName}</div>}
        {lines}
        {!disabled && (
          <div className="monster-controls">
            {/* 5tr6/tzmy: "three mitflits", "spike launchers (4)": the count is the
                most common thing set after a pick, so it sits on the card, not behind edit. */}
            <label className="monster-count">
              count
              <input
                type="number"
                min="1"
                className="monster-count-input"
                value={countText ?? entity.count}
                // Clearing the box to type a new number keeps the last count until a
                // real one is typed, so the threat doesn't flicker to Trivial.
                onChange={(e) => {
                  const t = e.target.value
                  setCountText(t)
                  if (Number(t) >= 1) set({ count: Math.floor(Number(t)) })
                }}
                onBlur={() => setCountText(null)}
              />
            </label>
            {typeof controls === 'function' ? controls({ open: showBlock, setOpen }) : controls}
            <button type="button" className="link monster-edit" onClick={() => setEditing((e) => !e)}>
              {editing ? 'done' : 'edit'}
            </button>
          </div>
        )}
      </div>
      {showBlock && (panel ? createPortal(<div className="reading-block">{statView}</div>, panel.node) : statView)}
      {footer}
    </div>
  )
}
