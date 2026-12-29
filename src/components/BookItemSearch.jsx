import { useEffect, useRef, useState } from 'react'
import { ItemSearch } from '@521studios/pfsrd2-display'
import { useEditionSearch } from '../edition.js'
import { pfsrd2 } from '../api/pfsrd2.js'
import { pickedLine, searchBookItems } from '../itemQuery.js'

// The item picker of a treasure or equipment row. line: the row being filled;
// onPick(fields): its new fields. The row takes the item only once its pack size is known
// (755a): the API makes an equipment row's treasure line from the first qty saved.
export default function BookItemSearch({ line, onPick, ...props }) {
  const search = useEditionSearch(searchBookItems) // fe1z/wf91: the module's edition first
  const [adding, setAdding] = useState('')
  const latest = useRef()
  latest.current = { line, onPick } // other rows may change during the lookup
  const turn = useRef(0) // a newer pick, or the picker closing, cancels a lookup
  useEffect(() => () => void turn.current++, [])

  async function select(row) {
    const mine = ++turn.current
    setAdding(row.name)
    const fields = await pickedLine(row, latest.current.line.qty)
    if (mine !== turn.current) return
    setAdding('')
    latest.current.onPick(fields)
  }

  return (
    <>
      <ItemSearch search={search} suggestTraits={pfsrd2.suggestItemTraits} loadFacets={pfsrd2.loadItemFacets} levelFilter onSelect={select} {...props} />
      {adding && <p className="muted" role="status">Adding {adding}…</p>}
    </>
  )
}
