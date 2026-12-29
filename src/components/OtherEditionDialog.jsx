import { useEffect, useState } from 'react'
import { CreatureStatBlock } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import ReadDialog from './ReadDialog.jsx'
import RuleDialog from './RuleDialog.jsx'

// kdv8: a creature's other edition, to read ("→ Remastered" on its stat block). `id` is
// the link's "Monsters:3204" form, which the data API resolves. Its own block links back,
// so onOpen swaps the two. For an altered creature this is the published one, unaltered.
export default function OtherEditionDialog({ id, onOpen, onClose }) {
  const [found, setFound] = useState({}) // { id, data } or { id, error }
  const [rule, setRule] = useState(null) // the link whose rule is open over this block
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
    <>
      <ReadDialog label="The other edition's stat block" what="stat block" note="As published" data={data} error={error} onClose={onClose}>
        <div className="statblock">
          <CreatureStatBlock data={data} onLoadMonster={onOpen} onOpenLink={setRule} imageBaseUrl="/api/pfsrd2/images" />
        </div>
      </ReadDialog>
      {rule && <RuleDialog link={rule} onClose={() => setRule(null)} />}
    </>
  )
}
