import { useEffect, useMemo, useState } from 'react'
import { pfsrd2 } from './api/pfsrd2.js'
import { baseLink, cascade, loadGearDocs } from './gearCascade.js'

// 5aq5: the loadout's gear, run over the templated block (`creature`, null until it's there)
// for display only (the ref keeps the templated block). Fetching is async and keyed on the
// loadout and the printed links; the engine run is sync on the current block, so a template
// toggle never shows a stale or missing gear layer. While a new loadout's docs load, the
// last ones stay in use. A load failure leaves the block as printed.
// Returns { gear: cascade's answer or null, docs: loadGearDocs' }.
export function useGear(creature, { loadout, loadout_seeded }) {
  const loadKey = useMemo(
    () => JSON.stringify([(loadout || []).map((li) => li.ref), Boolean(loadout_seeded), (creature?.stat_block?.gear || []).map((g) => baseLink(g)?.aonid ?? null)]),
    [loadout, loadout_seeded, creature],
  )
  const [docs, setDocs] = useState(null)
  useEffect(() => {
    if (!creature) return
    let alive = true
    loadGearDocs(creature, loadout, loadout_seeded, pfsrd2)
      .then((d) => alive && setDocs(d))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [loadKey, !creature]) // eslint-disable-line react-hooks/exhaustive-deps
  const gear = useMemo(() => (creature && docs ? cascade(creature, docs) : null), [creature, docs])
  return { gear, docs }
}
