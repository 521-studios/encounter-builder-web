import { useEffect, useMemo, useState } from 'react'
import { encounters } from './api/encounters.js'
import { errorMessage } from './api/errors.js'
import { useEntries } from './useEntries.js'
import { contentRefs, gatherLicences } from './licences.js'

// r8kxw: the licences of everything in a module as it stands now. { ready, error, retry, orc, older, ogl, none,
// missing: [names of entries that couldn't be fetched], legacy: [names], unlinked: [names of things made
// in a room, which carry no licence] }.
export function useLicences(campaignId) {
  const [rooms, setRooms] = useState(null)
  const [error, setError] = useState(null)
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let alive = true
    setError(null)
    encounters.list(campaignId).then((r) => alive && setRooms(r || []), (e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [campaignId, again])
  const refs = useMemo(() => contentRefs(rooms || []), [rooms])
  const ids = useMemo(() => [...refs.entries.keys()], [refs])
  const { entryOf, failedOf, loading, onRetry } = useEntries(ids)
  const ready = Boolean(rooms) && !loading
  const found = useMemo(() => {
    if (!ready) return { orc: [], older: [], ogl: { pieces: [], text: '' }, none: [], missing: [], legacy: [], unlinked: [] }
    const entries = ids.map((id) => ({ id, entry: entryOf(id) })).filter((x) => x.entry)
    return {
      ...gatherLicences([
        ...entries.map(({ entry }) => ({ name: entry.name, license: entry.license })),
        ...refs.own.filter((o) => o.license),
      ]),
      missing: ids.filter(failedOf).map((id) => refs.entries.get(id) || `an entry (${id})`),
      legacy: [...new Set(entries.filter(({ entry }) => entry.edition === 'legacy').map(({ entry }) => entry.name))],
      unlinked: [...new Set(refs.own.filter((o) => !o.license && !o.base).map((o) => o.name))],
    }
  }, [ready, ids, refs]) // eslint-disable-line react-hooks/exhaustive-deps
  const retry = () => (rooms ? onRetry() : setAgain((n) => n + 1))
  return { ready, error, retry, ...found }
}
