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
        if (x.json) own.push({ name: name || 'Something with no name', license: x.json.license || null, base: Boolean(base) })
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
const isOgl = (l) => l.name === OGL || l.license === OGL
const part = (l, name) => l.sections?.find((s) => s.name === name)?.sections || []
const line = ({ name = '', text = '' }) => {
  const t = text.trim()
  return name && !t.toLowerCase().includes(name.toLowerCase()) ? `${name} ${t}`.trim() : t
}
const FIXED = ['Attribution', 'Attributing us', 'Reserved Material', 'Expressly Designated Licensed Material']

const isBook = (s) => !FIXED.includes(s.name) && !isOrc(s) && !isOgl(s) && !s.sections
// A Monster Lab creature under both says what of it is under which.
const MIXED = 'What is under which licence'

// pieces: [{ name, license }]. Answers { orc: [credit lines], older: [credit lines of
// books an ORC entry credits besides], ogl: { pieces: [{ name, lines }], text },
// none: [names of the pieces that carry no licence we know] }. A creature mixed of both is in both.
export function gatherLicences(pieces) {
  const lines = new Set(), older = new Set(), none = new Set()
  const ogl = new Map()
  let text = ''
  for (const { name, license } of pieces) {
    let known = false
    const read = (l) => {
      // Some OGL entries have the ORC's parts in them too, for the ORC books they credit.
      for (const s of [...part(l, 'Attribution'), ...part(l, 'Attributing us')]) lines.add(line(s))
      if (isOrc(l)) {
        known = true
        // A book named beside the four parts (Bestiary, Core Rulebook) came out under the OGL: it's
        // credited, but never as ORC material.
        const books = (l.sections || []).filter((s) => isBook(s))
        for (const s of books) older.add(line(s))
      } else if (isOgl(l)) {
        known = true
        text ||= l.text || ''
        const has = ogl.get(name) || new Set()
        for (const s of l.sections || []) if (isBook(s)) has.add(line(s))
        ogl.set(name, has)
      }
      for (const s of l.sections || []) if (isOrc(s) || isOgl(s)) read(s)
    }
    if (license) read(license)
    for (const s of ogl.has(name) ? part(license, MIXED) : []) if (s.text) ogl.get(name).add(`${s.name}: ${s.text}`)
    if (!known) none.add(name)
  }
  const list = (s) => [...s].filter(Boolean)
  return {
    orc: list(lines),
    older: list(older),
    ogl: { pieces: [...ogl].map(([name, l]) => ({ name, lines: list(l) })), text },
    none: list(none),
  }
}

// The author's line: "© 2027 Ann Author. Published by Some Press."
export const creditLine = ({ year, holder, publisher }) => `© ${year} ${holder.trim()}.${publisher?.trim() ? ` Published by ${publisher.trim()}.` : ''}`

// What a copy says of each author before it (one of its `credits`).
export const basedOn = (c) => `Based on ${c.module}. ${creditLine(c)} Story and pictures CC BY 4.0, game rules ORC. This copy may have been changed.`
