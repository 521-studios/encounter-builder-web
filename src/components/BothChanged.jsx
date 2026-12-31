import { useEffect, useRef } from 'react'
import { CONTENT_TYPE_LABELS } from '../model.js'

// 65f2k: someone else saved a change to the same thing as you. Theirs is on the page; this
// keeps what you had, so nothing you typed goes without a word (module-sharing.md §5).

const plain = (key) => (key === 'body' ? 'text' : key.replace(/_/g, ' '))
const isText = (v) => ['string', 'number'].includes(typeof v) && v !== ''

// "Monster: count", "Notes": the row's kind and title, then the field.
function what(change, enc) {
  const [field, id, ...rest] = change.path
  const row = field === 'content' && (enc.content || []).find((c) => c.id === id)
  if (!row) return plain(field)
  const title = row[rest[0]]?.title || row[rest[0]]?.nickname || row[rest[0]]?.name
  const name = `${CONTENT_TYPE_LABELS[row.type] || plain(row.type)}${title ? ` “${title}”` : ''}`
  return rest.length > 1 ? `${name}, ${plain(rest.at(-1))}` : name
}

// The save body with your version of one change in it.
export function putBack(input, { path, mine }) {
  const set = (v, [k, ...rest]) => {
    if (k === undefined) return mine
    if (Array.isArray(v)) return v.map((r) => (r.id === k ? set(r, rest) : r))
    return { ...v, [k]: set(v?.[k], rest) }
  }
  return set(input, path)
}

const stillThere = ({ path: [field, id] }, enc) => field !== 'content' || !id || enc.content.some((c) => c.id === id)

export default function BothChanged({ changes, enc, onPutBack, onDismiss }) {
  const box = useRef(null)
  const some = changes.length > 0
  useEffect(() => {
    if (some) box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [some])
  return (
    <div role="status" ref={box}>
      {some && (
        <div className="release-gaps" data-testid="both-changed">
          <p className="release-gaps-head">Someone else changed this at the same time. Their version is on the page; this is yours.</p>
          <ul className="release-gaps-list">
            {changes.map((c) => (
              <li key={c.path.join()}>
                <strong>{what(c, enc)}</strong>
                {isText(c.mine) && <blockquote className="both-changed-mine">{c.mine}</blockquote>}
                {(c.mine == null || c.mine === '') && ' (you cleared it)'}{' '}
                {onPutBack && stillThere(c, enc) && (
                  <button type="button" className="link" aria-label={`Use my version of ${what(c, enc)}`} onClick={() => onPutBack(c)}>Use mine</button>
                )}
              </li>
            ))}
          </ul>
          <div className="release-gaps-actions">
            <button type="button" onClick={onDismiss}>Keep theirs</button>
          </div>
        </div>
      )}
    </div>
  )
}
