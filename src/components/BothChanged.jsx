import { useEffect, useRef, useState } from 'react'
import { CONTENT_TYPE_LABELS, OBJECT_STATS, monsterTitle } from '../model.js'

// 65f2k: a change of yours lost to one made somewhere else to the same field. That one is on the
// page; this keeps yours, so nothing you typed goes without a word (module-sharing.md §5).

// The page's words for the fields whose names aren't them.
const FIELDS = {
  name: 'name', body: 'text', dc: 'DC', notes: 'Notes', chapter_id: 'Chapter', room_type: 'Room type', printed_threat: 'Printed threat',
  edition: 'Edition', map_positions: 'Map layout', content: 'The order of the rows', exits: 'Exits', preconditions: 'Preconditions', repeats: 'Repeats', map_image: 'Room picture', map_region: 'Place on the chapter map',
  party_level: 'Party level', party_size: 'Number of PCs', treasure_bundles: 'Treasure bundles', source: 'page', qty: 'quantity', gate: 'check to find it', only_in: 'variants', min_successes: 'required successes',
  ...Object.fromEntries(OBJECT_STATS.map(([k, label]) => [k, label])),
}
const word = (key) => FIELDS[key] || key.replace(/_/g, ' ')
const titleOf = (type, v, entryOf) => (['monster', 'hazard', 'affliction', 'treasure'].includes(type) ? v?.name || monsterTitle(v, entryOf, type === 'monster' ? 'creature' : type === 'treasure' ? 'item' : type) : v?.title || v?.name || v?.skill) || ''

// "Room name", "Skill check “Athletics”, DC": the row's kind and title, then the field.
function what({ path: [field, id, part, ...rest] }, enc, entryOf, labels) {
  if (labels?.[field]) return labels[field]
  if (field === 'name') return 'Room name'
  const row = field === 'content' && id && (enc.content || []).find((c) => c.id === id)
  if (field === 'content' && id && !row) return CONTENT_TYPE_LABELS[part]?.replace(/ \(.*\)$/, '') || 'A row'
  if (!row) return word(field)
  const title = titleOf(row.type, row[part || Object.keys(row).find((k) => k !== 'id' && k !== 'type')], entryOf)
  const name = `${(CONTENT_TYPE_LABELS[row.type] || word(row.type)).replace(/ \(.*\)$/, '')}${title ? ` “${title}”` : ''}`
  const key = rest.at(-1) ?? (part === 'monster' || part === row.type || part === 'markdown' ? null : part)
  return key && key !== 'ref' && key !== 'body' ? `${name}, ${word(key)}` : name
}

// What yours was, in words.
function words(v, { path, siblings, entryOf }) {
  const key = path.at(-1)
  if (key === 'edition') return v === 'legacy' ? 'Legacy' : 'Remastered'
  if (v == null || v === '' || (Array.isArray(v) && !v.length)) return null
  if (['map_image', 'map_region', 'map_positions'].includes(key)) return null
  if (key === 'chapter_id') return siblings.chapters.find((c) => c.id === v)?.name || null
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v !== 'object') return String(v)
  if (Array.isArray(v)) return v.map((x) => words(x, { path: [], siblings, entryOf })).filter(Boolean).join('\n') || null
  if (key === 'ref') return monsterTitle({ ref: v }, entryOf, 'entry')
  const room = siblings.rooms.find((r) => r.id === (v.to_encounter_id || v.after_encounter_id))?.name
  const inner = v.monster || v.treasure
  return [
    v.ref ? v.name || monsterTitle(v, entryOf, 'entry') : v.title || v.name || v.label, room && `to ${room}`, v.skill, v.dc ? `DC ${v.dc}` : '', v.page ? `p. ${v.page}` : '',
    inner && words(inner, { path: [], siblings, entryOf }), v.text || v.body || v.note,
  ].filter(Boolean).join(', ') || null
}

// 9ivcj: leaving a field can add a line here, and a press is what leaves it: the page moved under the
// press, which then did nothing. So what's shown waits until the press is over. A list opened by a press,
// and a drag, can end without a mouseup; what comes next ends those.
const RELEASES = ['mouseup', 'click', 'contextmenu', 'dragend', 'change', 'keydown']
function useAfterPress(value) {
  const pressed = useRef(false)
  const shown = useRef(value)
  const [, redraw] = useState(0)
  useEffect(() => {
    const down = () => { pressed.current = true }
    const up = (e) => {
      if (!pressed.current || (e.type === 'change' && e.target.tagName !== 'SELECT')) return // the field left sends one too
      if (e.type === 'click') pressed.current = false // it has its button, and what the button does shows at once
      // A mouseup's click follows at once.
      setTimeout(() => {
        pressed.current = false
        redraw((n) => n + 1)
      })
    }
    window.addEventListener('mousedown', down, true) // a tap sends one too, before the field is left
    RELEASES.forEach((e) => window.addEventListener(e, up, true))
    return () => {
      window.removeEventListener('mousedown', down, true)
      RELEASES.forEach((e) => window.removeEventListener(e, up, true))
    }
  }, [])
  if (!pressed.current) shown.current = value
  return shown.current
}

// onKeepOther gets the lines on show: one that came during the press hasn't been seen, so it stays.
// enc: the room; a chapter, the settings and a module have no rows, and `labels` for their fields.
export default function BothChanged({ changes: now, enc, labels, entryOf, chapters = [], rooms = [], onUseMine, onKeepOther }) {
  const changes = useAfterPress(now)
  const box = useRef(null)
  const [away, setAway] = useState(false) // scrolled off, on a phone
  const some = changes.length > 0
  const place = (c) => c.path[0] === 'map_positions' // one line for the map, however many rooms we both moved
  const lines = changes.filter((c, i) => !place(c) || changes.findIndex(place) === i)
  useEffect(() => {
    if (!some || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting))
    io.observe(box.current)
    return () => io.disconnect()
  }, [some])
  // The button pressed goes; keyboard focus lands on the next one.
  const useMine = (change, i) => {
    onUseMine(now.find((c) => c.path.join('\n') === change.path.join('\n')) || change) // mine as it is now, if this press left that field
    requestAnimationFrame(() => {
      const left = box.current?.querySelectorAll('.both-changed-use') || []
      left[Math.min(i, left.length - 1)]?.focus()
    })
  }
  return (
    <div role="status">
      {some && (
        <div className="release-gaps both-changed" data-testid="both-changed" ref={box} tabIndex={-1}>
          <p className="release-gaps-head">This was also changed somewhere else. That version is on the page now; yours is below.</p>
          <ul className="release-gaps-list">
            {lines.map((c, i) => {
              const name = what(c, enc, entryOf, labels)
              const mine = words(c.mine, { path: c.path, siblings: { chapters, rooms }, entryOf })
              const cleared = c.path[0] !== 'edition' && !place(c) && (c.mine == null || c.mine === '' || c.mine?.length === 0)
              const there = c.path[0] !== 'content' || !c.path[1] || enc.content.some((r) => r.id === c.path[1])
              return (
                <li key={c.path.join()}>
                  <strong>{name}</strong>
                  {mine && <blockquote className="both-changed-mine">{mine}</blockquote>}
                  {cleared && ' (you cleared it)'}{' '}
                  {!there && <span className="muted">This was removed somewhere else. Copy your text if you still need it.</span>}
                  {onUseMine && there && (
                    <button type="button" className="link both-changed-use" aria-label={`Use mine: ${name}`} onClick={() => useMine(c, i)}>Use mine</button>
                  )}
                </li>
              )
            })}
          </ul>
          <div className="release-gaps-actions">
            <button type="button" onClick={() => onKeepOther(changes)}>{lines.length > 1 ? 'Keep the others' : 'Keep the other'}</button>
          </div>
        </div>
      )}
      {some && away && (
        <button type="button" className="both-changed-away" onClick={() => { box.current?.scrollIntoView({ block: 'center' }); box.current?.focus({ preventScroll: true }) }}>
          Also changed somewhere else: see both
        </button>
      )}
    </div>
  )
}
