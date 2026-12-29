import { useEffect, useRef } from 'react'

// A book entry to read over the encounter: another edition's block, a spell. Close stays
// in view; Escape closes too. children draws `data` once it's here.
export default function ReadDialog({ label, what, note, data, error, onClose, children }) {
  const ref = useRef(null)
  useEffect(() => ref.current.showModal(), [])
  return (
    <dialog ref={ref} className="challenge-dialog edition-dialog" aria-label={label} onClose={onClose}>
      <div className="edition-dialog-bar">
        <button type="button" className="link" onClick={() => ref.current.close()}>Close</button>
        {note && <span className="muted">{note}</span>}
      </div>
      {error && <p className="error" role="alert">Could not load {what}: {error}</p>}
      {!data && !error && <p className="muted" role="status">Loading {what}…</p>}
      {data && children}
    </dialog>
  )
}
