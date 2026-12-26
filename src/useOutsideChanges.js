import { useEffect, useRef, useState } from 'react'
import { refGameId } from './ids.js'
import { same } from './mergeLate.js'

// Counts the changes to a row's ref that its view didn't make: a rune or template added in a view
// since closed can land late (cs7c). The view loads again on one, so it shows the change and its
// next edit keeps it. The view passes every ref it makes through `own`; `reload` counts one more.
export function useOutsideChanges(ref) {
  const made = useRef(new WeakSet())
  const shown = useRef(ref)
  const [changes, setChanges] = useState(0)
  const reload = () => setChanges((n) => n + 1)
  useEffect(() => {
    const was = shown.current
    shown.current = ref
    if (refGameId(was) === refGameId(ref) && !made.current.has(ref) && !same(was, ref)) reload()
  }, [ref])
  const own = (r) => {
    made.current.add(r)
    return r
  }
  return { changes, own, reload }
}
