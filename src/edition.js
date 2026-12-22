import { createContext, useContext, useMemo } from 'react'

// fe1z: a module's edition setting ('legacy' | 'remastered' | null). pfsrd2's search
// returns one row per legacy/remastered pair, remastered first with the other edition
// as `alternate`; a legacy module (Abomination Vaults cites Bestiary pages) wants the
// legacy side shown and picked instead, with the remastered one behind the ↔.
export const EditionContext = createContext(null)

export function preferEdition(results, edition) {
  if (!edition || !Array.isArray(results)) return results
  return results.map((r) => {
    if (r?.edition === edition || r?.alternate?.edition !== edition) return r
    const { alternate, ...rest } = r
    return { ...alternate, alternate: rest }
  })
}

// The module's edition applied to a search(q, filters) callback: creatures, hazards,
// afflictions and items (wf91).
export function useEditionSearch(search) {
  const edition = useContext(EditionContext)
  return useMemo(() => (edition ? (...a) => search(...a).then((rs) => preferEdition(rs, edition)) : search), [search, edition])
}
