// r8kxw: what a module's "Licences and credits" page says of the game content in it
// (521-architect docs/architecture/module-sharing.md §11). Every published entry carries its
// `license`, and so does a creature made in Monster Lab.
import { entryKey } from '@521studios/pfsrd2-display'

const ORC = 'ORC Notice'
const OGL = 'OPEN GAME LICENSE Version 1.0a'

// The entries the rooms are made of, wherever a room names one: a row, a creature's gear, a table's
// row, an item's base, a template or rune on it. { entries: Map id -> name, own: [{ name, license }] },
// where own are the records a room keeps whole: made here, in Monster Lab, or changed from an entry.
export function contentRefs(rooms) {
  const entries = new Map()
  const own = []
  const add = (id, name) => id && !(entries.get(id)) && entries.set(id, name || '')
  const walk = (v) => {
    if (!v || typeof v !== 'object') return
    if (Array.isArray(v)) return v.forEach(walk)
    for (const [k, x] of Object.entries(v)) {
      if (k === 'ref' && x) {
        const name = x.json?.name || x.name || ''
        const base = entryKey(x) || entryKey(x.base)
        // A record that carries its licence says it all; its base's own is still looked up.
        if (x.json) own.push({ name: name || 'Something with no name', license: x.json.license || null, entry: x.json, base: Boolean(base) })
        add(base, name)
        // A rune, a spell held in an item, a creature's template: effect_entry_id, template_game_id…
        for (const m of x.modifications || []) {
          for (const pre of new Set(Object.keys(m).map((key) => /^(.+_)(entry|game)_id$/.exec(key)?.[1]).filter(Boolean))) {
            add(m[`${pre}entry_id`] || m[`${pre}game_id`], m[`${pre}name`])
          }
        }
      } else walk(x)
    }
  }
  walk(rooms)
  return { entries, own }
}

const isOrc = (l) => l.name === ORC || l.license === 'Open RPG Creative license'
export const isOgl = (l) => l.name === OGL || l.license === OGL
const part = (l, name) => l.sections?.find((s) => s.name === name)?.sections || []
const line = ({ name = '', text = '' }) => {
  const t = text.trim()
  return name && !t.toLowerCase().includes(name.toLowerCase()) ? `${name} ${t}`.trim() : t
}
const FIXED = ['Attribution', 'Attributing us', 'Reserved Material', 'Expressly Designated Licensed Material']

const isBook = (s) => !FIXED.includes(s.name) && !isOrc(s) && !isOgl(s) && !s.sections
// A Monster Lab creature under both says what of it is under which.
const MIXED = 'What is under which licence'

// The pieces inside an entry or record that say which books they're from and have words of their own:
// [{ name, orc, old, books }]. One can be marked `licensed_under`, and then that decides (4qayb): under the ORC, or
// old (the OGL), whatever its books say. With no mark nothing is stated, and its edition and books tell.
const WORDS = ['text', 'effect', 'trigger', 'requirement', 'description', 'disable', 'routine', 'craft_requirements']
// Our own placeholder text names us as its source. We aren't a book, and our credit is in every licence already.
const OURS = 'Masterwork Tools'
function sourced(entry) {
  const found = []
  const walk = (v, key) => {
    if (!v || typeof v !== 'object' || key === 'license' || key === 'other_licenses') return
    const mark = v.licensed_under
    if (v !== entry && (mark === 'OGL' || mark === 'ORC' || (v.sources?.some((s) => s.name !== OURS) && WORDS.some((w) => v[w])))) {
      found.push({ name: v.name || 'text', orc: mark === 'ORC', old: mark === 'OGL' || (mark !== 'ORC' && v.edition === 'legacy'), books: (v.sources || []).map((s) => s.name).filter((b) => b && b !== OURS) })
    }
    for (const [k, x] of Object.entries(v)) walk(x, k)
  }
  walk(entry)
  return found
}

// The ones under the OGL, whatever the entry's licence says: marked so or legacy, or only in OGL books, as
// Reactive Strike (Rage of Elements) is though it's marked remastered. One ORC book makes it the newer printing.
const olderText = (entry, books) => sourced(entry).filter((t) => t.old || (!t.orc && t.books.length > 0 && t.books.every((b) => books[b]?.ogl)))

// A book's credit line in a licence, wherever in it the book is listed; '' if it isn't.
export const bookLine = (l, book) => (l?.sections || []).reduce((was, s) => was || (s.name === book && !s.sections ? line(s) : bookLine(s, book)), '')

// The same in all of a piece's licences: its own, and those beside it for what came from elsewhere (4qayb).
const lineOf = ({ license, entry }, book) => bookLine({ sections: [license, ...(entry?.other_licenses || [])].filter(Boolean) }, book)

// The books whose own record we need: for a credit line the piece's licence doesn't have, or to tell if it's under the OGL.
export const booksToRead = (pieces) => [...new Set(pieces.flatMap((p) =>
  sourced(p.entry).filter((t) => !t.orc).flatMap((t) => t.books.filter((b) => !t.old || !lineOf(p, b)))))].sort()

// Of those, the ones with no record, or with no credit line where one is due.
export const unreadBooks = (pieces, books) => {
  const due = new Set(pieces.flatMap((p) => olderText(p.entry, books).flatMap((t) => t.books).filter((b) => !lineOf(p, b))))
  return booksToRead(pieces).filter((b) => !books[b] || (due.has(b) && !books[b].line))
}

const label = (t) => (t.books.length ? `${t.name} (${t.books.join(', ')})` : t.name)

// pieces: [{ name, license, entry }], entry the whole record. books: { name: { line, ogl } } for booksToRead.
// Answers { orc: [credit lines], ogl: [{ name, lines, except: [what in it is under the ORC] }], older: { pieces: ['Ghoul: Medium (Core Rulebook)'],
// names: ['Ghoul'], lines }, the ORC entries with text from older books in them (OGL too), none: [names of
// the pieces that carry no licence we know] }. A creature mixed of both is in both.
export function gatherLicences(pieces, books = {}) {
  const lines = new Set(), none = new Set()
  const oldLines = new Map() // by its plain words: a licence has the line in bold, a book's record without
  const ogl = new Map(), older = new Map(), except = new Map()
  const into = (map, name, values) => map.set(name, new Set([...(map.get(name) || []), ...values]))
  for (const piece of pieces) {
    const { name, license, entry } = piece
    let known = false
    const listed = [] // books beside the ORC notice's four parts (Bestiary, Core Rulebook): never ORC material
    const read = (l, beside) => {
      // Some OGL entries have the ORC's parts in them too, for the ORC books they credit.
      for (const s of [...part(l, 'Attribution'), ...part(l, 'Attributing us')]) lines.add(line(s))
      if (isOrc(l)) {
        known = true
        listed.push(...(l.sections || []).filter(isBook))
      } else if (isOgl(l)) {
        known = true
        // Beside the record's own licence it covers only the older text in it, so the whole isn't called OGL.
        if (beside) listed.push(...(l.sections || []).filter(isBook))
        else into(ogl, name, (l.sections || []).filter(isBook).map(line))
      }
      for (const s of l.sections || []) if (isOrc(s) || isOgl(s)) read(s, beside)
    }
    if (license) {
      read(license)
      if (!known) none.add(name)
    }
    for (const l of entry?.other_licenses || []) {
      known = false
      read(l, true)
      if (!known) none.add(name)
    }
    // An entry under the OGL with ORC text in it, as a template brings: that isn't Open Game Content.
    if (license && isOgl(license)) {
      const pieces = sourced(entry).filter((t) => t.orc), named = new Set(pieces.flatMap((t) => t.books))
      const beside = (entry?.other_licenses || []).filter(isOrc).flatMap((l) => part(l, 'Attribution'))
      into(except, name, [...pieces.map(label), ...beside.map((s) => s.name).filter((b) => b && !named.has(b))])
    }
    const text = olderText(entry, books)
    const told = new Set(text.flatMap((t) => t.books))
    const credits = [...listed.map(line), ...[...told].map((b) => lineOf(piece, b) || books[b]?.line || b)]
    if (ogl.has(name)) into(ogl, name, part(license, MIXED).filter((s) => s.text).map((s) => `${s.name}: ${s.text}`))
    if (license && isOgl(license)) into(ogl, name, credits)
    else if (text.length || listed.length) {
      into(older, name, [...text.map(label), ...listed.filter((s) => !told.has(s.name)).map((s) => s.name)])
      for (const l of credits) oldLines.set(l.replace(/\*/g, '').replace(/\s+/g, ' ').trim(), l)
    }
  }
  const list = (s) => [...s].filter(Boolean)
  return {
    orc: list(lines),
    ogl: [...ogl].map(([name, l]) => ({ name, lines: list(l), except: list(except.get(name) || []) })),
    older: { pieces: [...older].map(([name, l]) => `${name}: ${list(l).join(', ')}`), names: [...older.keys()], lines: list(oldLines.values()) },
    none: list(none),
  }
}

// The author's line: "© 2027 Ann Author. Published by Some Press."
export const creditLine = ({ year, holder, publisher }) => `© ${year} ${holder.trim()}.${publisher?.trim() ? ` Published by ${publisher.trim()}.` : ''}`

// What a copy says of each author before it (one of its `credits`).
export const basedOn = (c) => `Based on ${c.module}. ${creditLine(c)} Story and pictures CC BY 4.0, game rules ORC (or the OGL where listed). This copy may have been changed.`
