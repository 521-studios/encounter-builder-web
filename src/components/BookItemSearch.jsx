import { useEffect, useRef, useState } from 'react'
import { ItemSearch } from '@521studios/pfsrd2-display'
import { useEditionSearch } from '../edition.js'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import { pickedLine, searchBookItems } from '../itemQuery.js'

const intoView = (el) => el?.scrollIntoView?.({ block: 'nearest' })

// The item picker of a treasure or equipment row. line: the row being filled;
// onPick(fields): its new fields. The row takes the item only once its pack size is known
// (755a): the API makes an equipment row's treasure line from the first qty saved.
export default function BookItemSearch({ line, onPick, ...props }) {
  const search = useEditionSearch(searchBookItems) // fe1z/wf91: the module's edition first
  const [adding, setAdding] = useState('')
  const [failed, setFailed] = useState('')
  const latest = useRef()
  latest.current = { line, onPick } // other rows may change during the lookup
  const turn = useRef(0) // a newer pick, or the picker closing, cancels a lookup
  useEffect(() => () => void turn.current++, [])

  async function select(row) {
    const mine = ++turn.current
    setAdding(row.name)
    setFailed('')
    try {
      const fields = await pickedLine(row, latest.current.line.qty)
      if (mine === turn.current) latest.current.onPick(fields)
    } catch (e) {
      if (mine === turn.current) setFailed(`Couldn't add ${row.name}: ${errorMessage(e).replace(/\.$/, '')}. Pick it again.`)
    }
    if (mine === turn.current) setAdding('')
  }

  return (
    <>
      {failed && <p className="error adding-item" role="alert" ref={intoView}>{failed}</p>}
      <ItemSearch search={search} suggestTraits={pfsrd2.suggestItemTraits} loadFacets={pfsrd2.loadItemFacets} levelFilter onSelect={select} {...props} />
      {/* The results hide while this shows (CSS), so it is where the GM tapped, not below them. */}
      {adding && <p className="muted adding-item" role="status" ref={intoView}>Adding {adding}…</p>}
    </>
  )
}
