import { useLayoutEffect, useRef } from 'react'
import { mergeLate } from '../mergeLate.js'
import { reorderById } from '../model.js'
import EncounterContent from './EncounterContent.jsx'

const TYPES = ['markdown', 'box_text', 'image']
// The last opened page of each one, by `of`: an upload from a closed page goes through it.
const newest = new Map()
// For the page itself, which may be open on a tab without its Story. change puts fn(the rows as they
// are now) on the page, and saves; ready: the page has read its record.
export function useStory(of, change, ready = true) {
  const mine = useRef(change)
  mine.current = change
  useLayoutEffect(() => {
    if (ready) newest.set(of, mine)
  }, [of, ready])
  return change
}

// qkv8e: a module's or a chapter's own text and pictures: an introduction, its credits, a handout.
// Rows as in a room's content, of three types. A reader sees them as a room's, or nothing if there are none.
//   of      the record's key in the store
//   place   'module' or 'chapter'
//   change  useStory's answer
//   upload  sends a picture; left out where there's nowhere to send one (not signed in)
export default function Story({ of, place, content, readOnly, rooms, onOpenEncounter, upload, change }) {
  if (readOnly && !content.length) return null
  // was: the row the edit was made from. If it has changed since, only what the edit changed goes in (cs7c).
  const setItem = (id, fields, was) => newest.get(of).current((rows) => rows.map((c) => (c.id !== id ? c : was && c !== was ? mergeLate(was, { ...was, ...fields }, c) : { ...c, ...fields })))
  return (
    <section className="story" data-testid="story">
      {!readOnly && <h3>Text and pictures</h3>}
      <EncounterContent
        content={content}
        types={TYPES}
        place={place}
        play={false}
        released={readOnly}
        siblings={rooms}
        onOpenEncounter={onOpenEncounter}
        uploadImage={upload}
        onSetItem={setItem}
        onAdd={(item) => change((rows) => [...rows, item])}
        onRemove={(id) => change((rows) => rows.filter((c) => c.id !== id))}
        onReorder={(from, to) => change((rows) => reorderById(rows, from, to))}
      />
    </section>
  )
}
