import { useEffect, useMemo, useState } from 'react'
import { encounters } from './api/encounters.js'
import { pfsrd2 } from './api/pfsrd2.js'
import { errorMessage } from './api/errors.js'
import { useEntries } from './useEntries.js'
import { contentRefs, booksToRead, gatherLicences, unreadBooks } from './licences.js'

// r8kxw: the licences of everything in a module as it stands now. { ready, error, retry, orc, ogl, older, none,
// missing: [names of entries, and of books, whose licence or credit line couldn't be fetched], legacy: [names], unlinked: [names of things made
// in a room, which carry no licence], anyOgl, published, rooms }.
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
  const loaded = Boolean(rooms) && !loading
  // Everything to read a licence from, and the books in it whose own record says the rest.
  const pieces = useMemo(() => {
    const entries = loaded ? ids.map(entryOf).filter(Boolean) : []
    return [...entries.map((entry) => ({ name: entry.name, license: entry.license, entry })), ...refs.own]
  }, [loaded, ids, refs]) // eslint-disable-line react-hooks/exhaustive-deps
  const wanted = useMemo(() => (loaded ? booksToRead(pieces) : []), [loaded, pieces])
  const [books, setBooks] = useState({})
  useEffect(() => {
    let alive = true
    const need = wanted.filter((b) => !(b in books))
    if (need.length) pfsrd2.bookRecords(need).then((got) => alive && setBooks((b) => ({ ...b, ...got })))
    return () => {
      alive = false
    }
  }, [wanted, books])
  const ready = loaded && wanted.every((b) => b in books)
  const found = useMemo(() => {
    const anyOgl = false, published = ids.length > 0
    if (!ready) return { anyOgl, published, orc: [], ogl: [], older: { pieces: [], names: [], lines: [] }, none: [], missing: [], legacy: [], unlinked: [] }
    const got = gatherLicences(pieces, books)
    return {
      ...got,
      anyOgl: got.ogl.length > 0 || got.older.pieces.length > 0,
      published, // it holds entries of Paizo's
      missing: [...ids.filter(failedOf).map((id) => refs.entries.get(id) || `an entry (${id})`), ...unreadBooks(pieces, books)],
      legacy: [...new Set(pieces.filter(({ entry }) => entry.edition === 'legacy').map((p) => p.name))],
      unlinked: [...new Set(refs.own.filter((o) => !o.license && !o.base).map((o) => o.name))],
    }
  }, [ready, pieces, wanted, books, ids, refs]) // eslint-disable-line react-hooks/exhaustive-deps
  const retry = () => {
    if (!rooms) return setAgain((n) => n + 1)
    onRetry()
    setBooks((b) => Object.fromEntries(Object.entries(b).filter(([, r]) => r?.line)))
  }
  return { ready, error, retry, rooms, ...found }
}
