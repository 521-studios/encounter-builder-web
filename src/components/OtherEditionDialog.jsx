import { useEffect, useRef, useState } from 'react'
import { CreatureStatBlock } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'

// kdv8: a creature's other edition, to read ("→ Remastered" on its stat block). `id` is
// the link's "Monsters:3204" form, which the data API resolves. Its own block links back,
// so onOpen swaps the two. For an altered creature this is the published one, unaltered.
export default function OtherEditionDialog({ id, onOpen, onClose }) {
  const ref = useRef(null)
  const [found, setFound] = useState({}) // { id, data } or { id, error }
  useEffect(() => ref.current.showModal(), [])
  useEffect(() => {
    let alive = true
    pfsrd2.entryFull(id).then(
      (data) => alive && setFound({ id, data }),
      (e) => alive && setFound({ id, error: errorMessage(e) }),
    )
    return () => {
      alive = false
    }
  }, [id])
  const { data, error } = found.id === id ? found : {}
  return (
    <dialog ref={ref} className="challenge-dialog edition-dialog" aria-label="The other edition's stat block" onClose={onClose}>
      <div className="edition-dialog-bar">
        <button type="button" className="link" onClick={() => ref.current.close()}>Close</button>
        <span className="muted">As published</span>
      </div>
      {error && <p className="error" role="alert">Could not load stat block: {error}</p>}
      {!data && !error && <p className="muted" role="status">Loading stat block…</p>}
      {data && (
        <div className="statblock">
          <CreatureStatBlock data={data} onLoadMonster={onOpen} get={pfsrd2.templatesGet} imageBaseUrl="/api/pfsrd2/images" />
        </div>
      )}
    </dialog>
  )
}
