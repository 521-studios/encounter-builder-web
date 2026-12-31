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
        for (const m of x.modifications || []) add(m.effect_entry_id || m.effect_game_id, m.effect_name)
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
const names = (text = '') => text.slice(text.indexOf(':') + 1).trim().replace(/^\[?none\]?\.?$/i, '')

// pieces: [{ name, license }]. Answers { orc: { lines, reserved, designated }, ogl: { pieces: [{ name, lines }], text },
// none: [names of the pieces that carry no licence we know] }. A creature mixed of both is in both.
export function gatherLicences(pieces) {
  const lines = new Set(), reserved = new Set(), designated = new Set(), none = new Set()
  const ogl = new Map()
  let text = ''
  for (const { name, license } of pieces) {
    let known = false
    const read = (l) => {
      if (isOrc(l)) {
        known = true
        // A book named after the four parts is one more it's based on.
        const books = (l.sections || []).filter((s) => !FIXED.includes(s.name) && !isOgl(s) && !isOrc(s) && !s.sections)
        for (const s of [...part(l, 'Attribution'), ...part(l, 'Attributing us'), ...books]) lines.add(line(s))
        for (const s of l.sections || []) {
          if (s.name === 'Reserved Material' && names(s.text)) reserved.add(names(s.text))
          if (s.name === 'Expressly Designated Licensed Material' && names(s.text)) designated.add(names(s.text))
        }
      } else if (isOgl(l)) {
        known = true
        text ||= l.text || ''
        const has = ogl.get(name) || new Set()
        for (const s of l.sections || []) if (!isOrc(s) && !isOgl(s)) has.add(line(s))
        ogl.set(name, has)
      }
      for (const s of l.sections || []) if (isOrc(s) || isOgl(s)) read(s)
    }
    if (license) read(license)
    if (!known) none.add(name)
  }
  const list = (s) => [...s].filter(Boolean)
  return {
    orc: { lines: list(lines), reserved: list(reserved), designated: list(designated) },
    ogl: { pieces: [...ogl].map(([name, l]) => ({ name, lines: list(l) })), text },
    none: list(none),
  }
}

// The author's line: "© 2027 Ann Author. Published by Some Press."
export const creditLine = ({ year, holder, publisher }) => `© ${year} ${holder.trim()}.${publisher?.trim() ? ` Published by ${publisher.trim()}.` : ''}`
