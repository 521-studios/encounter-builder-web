import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { BASE, MERGED, carry, fork, lineFrom } from './revs.js'
import { mergeSaves, putAt, valueAt } from './mergeSaves.js'
import { same } from './mergeLate.js'
import { addBothChanged, bothChanged, dropBothChanged, subscribeBoth } from './bothChanged.js'
import { dirtyEdit, newestOf, onLeave, pendingEdit } from './store/store.js'

// 65f2k: a page of one small record (a chapter, the settings, a module's name and book) that
// someone else may be saving too. What they saved goes on the page; where we both changed one
// field theirs shows and mine is kept in the box (BothChanged), but not while I'm typing: then it
// waits until I leave the field. EncounterEditor does the same for a room's rows.
//   of      { key, cid, id, name, view }, as bothChanged.js keeps it
//   toInput a save body of an answer
//   read    a save body of the page as it is now
//   write   puts fields of a save body on the page; one that's undefined was cleared
//   save    saves the page as it is now
//   settles optional: 'mine' or 'theirs' for a clash that's no choice to put to anyone
export function useMergedSaves(of, { toInput, read, write, save, settles = () => null }) {
  const line = useRef(undefined)
  const held = useRef([])
  const answer = useRef(null) // the last save's, as a save body: with no sign-in there's no line
  const root = useRef(null) // the element the page's fields are in
  const [combined, setCombined] = useState(false)
  const changes = useSyncExternalStore(subscribeBoth, () => bothChanged(of.key))
  useEffect(() => {
    if (!combined) return
    const t = setTimeout(() => setCombined(false), 6000)
    return () => clearTimeout(t)
  }, [combined])

  const typing = () => document.visibilityState !== 'hidden' && Boolean(root.current?.contains(document.activeElement) && document.activeElement.matches('input, select, textarea'))
  const put = (now, next) => {
    const patch = Object.fromEntries([...new Set([...Object.keys(now), ...Object.keys(next)])].filter((k) => !same(now[k], next[k])).map((k) => [k, next[k]]))
    if (Object.keys(patch).length) write(patch)
  }
  const settle = () => {
    const both = held.current
    if (!both.length) return
    held.current = []
    const now = read()
    const theirs = (v) => both.reduce((out, c) => putAt(out, c.path, c.saved), v)
    const was = line.current
    line.current = { ...was, input: theirs(was.input), ...(was.filled && { filled: theirs(was.filled) }), ...(was.failed && { failed: [...was.failed, theirs(was.failed.at(-1))] }) }
    addBothChanged(of, both.map((c) => ({ ...c, mine: valueAt(now, c.path) })).filter((c) => !same(c.mine, c.saved)))
    put(now, theirs(now))
    if (dirtyEdit(of.key)) save()
  }
  const settleRef = useRef(settle)
  settleRef.current = settle
  useEffect(() => () => settleRef.current(), []) // declared before the page's own flush on leaving
  useEffect(() => onLeave(() => settleRef.current()), []) // hiding or closing the tab, signing out

  return {
    root,
    changes,
    combined,
    // The page has read `rec`. An edit of it still on its way out (the page was closed and opened
    // again) goes on: its line, and its body to show. So does one saved since `rec` was read.
    begin(rec) {
      const pending = pendingEdit(of.key)
      const now = newestOf(of.key, rec)
      line.current = pending?.from?.[BASE] ?? fork(now)?.[BASE]
      return pending?.record ?? (now === rec ? undefined : toInput(now))
    },
    // What a save starts from.
    from: () => ({ [BASE]: line.current }),
    // A field as last sent or saved, for one the page can't save as it is (a name cleared, to type another).
    last: (k) => (line.current?.failed?.at(-1) ?? line.current?.input ?? (line.current ? toInput(line.current.rec) : answer.current))?.[k],
    adopt(saved) {
      answer.current = toInput(saved)
      if (!saved[MERGED]) return
      const { sent, filled, lost } = saved[MERGED]
      const now = read()
      const body = toInput(saved)
      const merged = mergeSaves(filled, carry(sent, now, filled), body)
      const clashes = [...held.current, ...lost, ...merged.lost]
      const value = clashes.filter((c) => settles(c) === 'mine').reduce((out, c) => putAt(out, c.path, c.mine), merged.value)
      const clash = new Map(clashes.filter((c) => !settles(c)).map((c) => [c.path.join('\n'), c.path]))
      const both = [...clash.values()].map((path) => ({ path, mine: valueAt(now, path), saved: valueAt(body, path) })).filter((c) => !same(c.mine, c.saved))
      held.current = typing() ? both : []
      const holding = (v) => held.current.reduce((out, c) => putAt(out, c.path, valueAt(now, c.path)), v)
      line.current = lineFrom(saved, holding(body))
      if (!held.current.length) addBothChanged(of, both)
      put(now, holding(value))
      setCombined(true)
      if (!same(value, body) || dirtyEdit(of.key)) save()
    },
    leave: () => settle(),
    useMine(change) {
      const now = read()
      // The map's layout is one choice, however many rooms we both moved.
      const all = changes.filter((c) => c === change || [c, change].every((x) => x.path[0] === 'map_positions'))
      const again = ({ path, mine, saved }) => ![mine, saved].some((v) => same(v, valueAt(now, path)))
      if (all.some(again) && !window.confirm('This has been changed again since. Replace it with yours?')) return
      put(now, all.reduce((out, c) => putAt(out, c.path, c.mine), now))
      all.forEach((c) => dropBothChanged(of.key, c))
      save()
    },
    keepOther: (shown) => shown.forEach((c) => dropBothChanged(of.key, c)),
  }
}
