import { useEffect, useState } from 'react'
import { HazardStatBlock } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'

// Renders a hazard's stat block from its game_id via the shared display library.
// Hazards are flat-doc entities (not creature-shaped), so this uses HazardStatBlock,
// not CreatureStatBlock. Data-as-props: fetch the full entry, hand it over.
// gql1.7: a custom line has no gameId; its block comes in as json and isn't fetched.
// `print`: on the print sheet, where links can't be followed.
export default function HazardView({ gameId, json, print }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!gameId) return
    let alive = true
    setData(null)
    setError(null)
    pfsrd2
      .entryFull(gameId)
      .then((d) => alive && setData(d.entry ? d.entry : d))
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [gameId])

  const shown = gameId ? data : json
  if (gameId && error) return <p className="error">Could not load hazard: {error}</p>
  if (!shown) return <p className="muted">Loading hazard…</p>
  return (
    <div className="hazardcard">
      <HazardStatBlock data={shown} get={print ? undefined : pfsrd2.templatesGet} />
    </div>
  )
}
