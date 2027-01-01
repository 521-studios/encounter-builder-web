// x7072: modules adapted from someone else's adventure (521-architect
// docs/architecture/module-sharing.md section 12).
import { entryKey } from '@521studios/pfsrd2-display'

export const BY = 'CC-BY-4.0'
export const BY_SA = 'CC-BY-SA-4.0'

// What an original may be under for us to adapt it. The API has the same list (model/adapted.go).
export const ORIGINALS = {
  'CC-BY-SA-4.0': 'CC BY-SA 4.0', 'CC-BY-SA-3.0': 'CC BY-SA 3.0', 'CC-BY-SA-2.5': 'CC BY-SA 2.5', 'CC-BY-SA-2.0': 'CC BY-SA 2.0',
  'CC-BY-4.0': 'CC BY 4.0', 'CC-BY-3.0': 'CC BY 3.0', 'CC-BY-2.5': 'CC BY 2.5', 'CC-BY-2.0': 'CC BY 2.0', 'CC-BY-1.0': 'CC BY 1.0',
  'CC0-1.0': 'CC0 1.0', 'public-domain': 'the public domain',
}
export const licenceName = (l) => ORIGINALS[l] || l
// The address of a story's licence, which is one of two.
export const storyUrl = (l) => `https://creativecommons.org/licenses/${l === BY_SA ? 'by-sa' : 'by'}/4.0/`
export const isFree = (l) => l === 'CC0-1.0' || l === 'public-domain' // these ask for no notice
const isShareAlike = (l) => /^CC-BY-SA-/.test(l || '')

// Where a module comes from, out of an API answer or a context. A run keeps its module's, for printing.
export const lineageOf = (m) => ({ moduleId: m.moduleId || m.id, open: m.open || null, credits: m.credits || [], adaptedFrom: m.adaptedFrom || m.adapted_from || [] })

// What the story is under, or has to be if it's opened.
export const storyLicence = ({ open, credits, adaptedFrom }) => open?.licence || ([...adaptedFrom, ...credits].some((x) => isShareAlike(x.licence)) ? BY_SA : BY)

// Whose work the short notice is about: { rows, holders, licence }, or null where nothing is published.
// A copy's own additions aren't, so there it's about the module it was copied from.
export function noticeOf({ open, credits, adaptedFrom }) {
  const rows = open ? adaptedFrom : adaptedFrom.filter((a) => a.locked)
  // An adaptation of a BY-SA work can only have been published by someone whose credit is BY-SA too: an earlier
  // author under CC BY had nothing to do with it.
  const authors = !open && rows.some((a) => isShareAlike(a.licence)) ? credits.filter((c) => isShareAlike(c.licence)) : credits
  if (!rows.length || !(open || authors.length)) return null
  return { rows, holders: [...new Set([...authors, open].filter(Boolean).map((c) => c.holder))], licence: storyLicence({ open, credits, adaptedFrom: rows }) }
}

export const sentence = (s) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)
export const moduleAddress = (id) => `${window.location.origin}/?module=${encodeURIComponent(id)}&view=licences`

// Names from Paizo's setting that people know, which our licences can't give away. Not complete, and only
// a warning. Ones that are also ordinary words, or older than Paizo (Asmodeus), aren't in it.
const PAIZO = ['Abadar', 'Absalom', 'Andoran', 'Andoren', 'Chelish', 'Osirian', 'Taldan', 'Ustalavic', 'Arazni', 'Aroden', 'Aspis Consortium', 'Brevoy', 'Calistria', 'Cayden Cailean', 'Cheliax', 'Desna', 'Erastil', 'Golarion', 'Gorum',
  'Gozreh', 'Hellknight', 'Hellknights', 'Inner Sea', 'Iomedae', 'Irori', 'Jalmeray', 'Katapesh', 'Korvosa', 'Lamashtu', 'Lastwall', 'Magnimar', 'Mendev', 'Molthune', 'Mwangi', 'Nethys', 'Nidal',
  'Nirmathas', 'Norgorber', 'Numeria', 'Osirion', 'Pathfinder Society', 'Pharasma', 'Qadira', 'Rahadoum', 'Razmir', 'Red Mantis', 'Rovagug', 'Runelord', 'Runelords', 'Sandpoint', 'Sarenrae',
  'Shelyn', 'Starstone', 'Taldor', 'Tar-Baphon', 'Thuvia', 'Tian Xia', 'Torag', 'Urgathoa', 'Ustalav', 'Varisia', 'Whispering Tyrant', 'Worldwound', 'Zon-Kuthon']
const PAIZO_RE = new RegExp(`\\b(${[...PAIZO, ...PAIZO.map((n) => n.toUpperCase())].join('|')})(?=\\b|[nN]\\b)`, 'g')

// Those of them in what the owner typed. A published entry (a row's `ref`) has Paizo's names by right, and so has
// one changed from it; a creature or item made from nothing is the owner's own words.
export function paizoNames(...values) {
  const found = new Set()
  const walk = (v) => {
    if (typeof v === 'string') for (const m of v.matchAll(PAIZO_RE)) found.add(m[1])
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
      if (k === 'ref') {
        if (x?.json && !entryKey(x) && !entryKey(x.base)) walk(x.json)
      } else if (!['source', 'sources', 'license'].includes(k)) walk(x)
    }
  }
  walk(values)
  return [...found].sort()
}
