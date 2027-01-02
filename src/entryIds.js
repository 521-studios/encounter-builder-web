// xpph4: a ref saved before entry ids (ids.js) has only a game_id, which two kinds of record can
// share: an item and a trait, a creature and a spell. Every room we read passes through here: each
// such ref gets its entry_id, from the rules API and the kind of row it's in, so it loads the right
// record and the room's next save keeps the id.
import { pfsrd2 } from './api/pfsrd2.js'

const ITEM = ['equipment', 'weapons', 'armor', 'shields']
const CREATURE = ['monsters', 'npcs']
// The types a ref can be of, by the content item or list it's in, or by its key's prefix.
const TYPES = {
  monster: CREATURE,
  monsters: CREATURE,
  hazard: ['hazards', 'weatherhazards'],
  hazards: ['hazards', 'weatherhazards'],
  affliction: ['curses', 'diseases', 'equipment'], // a poison is equipment
  afflictions: ['curses', 'diseases', 'equipment'],
  treasure: ITEM,
  loadout: ITEM,
  effect_: [...ITEM, 'spells'], // a rune, a material, a scroll's spell
  template_: ['monster_templates', 'monster_families'],
}

const found = new Map() // game_id -> the entries it names, [{ entry_id, type, name }]; none for an id nobody knows
const unclear = new Set() // ids the kind of row didn't settle
const unanswered = new Set() // ids the rules API didn't answer about when a room was read
let quietUntil = 0 // after no answer in time, rooms don't wait again for a while
export const forgetEntryIds = () => (found.clear(), unclear.clear(), unanswered.clear(), (quietUntil = 0)) // for tests

const capital = (s) => s[0].toUpperCase() + s.slice(1)
const namesOf = (gameId) => (unclear.has(gameId) ? [...new Set(found.get(gameId).map((e) => e.name).filter(Boolean))] : [])
// What to call a row whose entry isn't here: never by its id.
export const nameWithout = (gameId, noun) => (namesOf(gameId).length === 1 ? namesOf(gameId)[0] : `${capital(noun)} (not loaded)`)
// Why a row with this game_id can't load, when it's the id: { line } under a creature's title, { whole }
// in place of a `noun`, and pick when only picking it again helps. Otherwise null.
export function idProblem(gameId, noun = 'item') {
  if (unclear.has(gameId)) {
    const names = namesOf(gameId)
    if (names.length === 1) {
      const why = 'more than one entry in the rules, so we can’t tell which one this is.'
      return { line: `“${names[0]}” matches ${why}`, whole: `Could not load ${names[0]}: it matches ${why}`, pick: true }
    }
    const why = `more than one entry in the rules has its id${names.length ? ` (${names.map((n) => `“${n}”`).join(', ')})` : ''}, so we can’t tell which one it is.`
    return { line: capital(why), whole: `Could not load ${noun}: ${why}`, pick: true }
  }
  const why = 'the rules didn’t answer when this page loaded. Reload the page to try again.'
  return unanswered.has(gameId) ? { line: capital(why), whole: `Could not load ${noun}: ${why}`, pick: false } : null
}

// A copy of v in which each ref with only a game_id is what fill(gameId, types) says of it: an entry id, or nothing.
function withIds(v, types, fill) {
  if (Array.isArray(v)) return v.map((x) => withIds(x, types, fill))
  if (!v || typeof v !== 'object') return v
  const out = {}
  for (const [k, x] of Object.entries(v)) {
    const pre = /^(|effect_|template_)game_id$/.exec(k)?.[1]
    const of = pre ? TYPES[pre] : types
    if (pre != null && of && x && !v[`${pre}entry_id`]) {
      const id = fill(x, of)
      if (id) out[`${pre}entry_id`] = id
    }
    // A hazard's and an affliction's row is under `monster` too. json is a whole record, and lab_record Monster Lab's.
    // params: a Monster Lab change's, whose kind says what it's of.
    const inside = k === 'params' ? (v.kind === 'template' ? TYPES.template_ : null) : (k === 'monster' && TYPES[v.type]) || TYPES[k] || types
    out[k] = k === 'json' || k === 'lab_record' ? x : withIds(x, inside, fill)
  }
  return out
}

function entryFor(gameId, types) {
  const all = found.get(gameId) || []
  const fit = all.length > 1 ? all.filter((e) => types.includes(e.type)) : all
  if (all.length > 1 && fit.length !== 1) unclear.add(gameId)
  return fit.length === 1 ? fit[0].entry_id : undefined
}

async function ask(ids, post) {
  for (let i = 0; i < ids.length; i += 500) { // the API's limit
    const refs = ids.slice(i, i + 500).map((game_id) => ({ game_id }))
    const res = await post('/resolve', JSON.stringify({ refs }))
    if (!res.ok) throw new Error(`resolve: ${res.status}`)
    for (const r of await res.json()) found.set(r.game_id, r.entry_id ? [{ entry_id: r.entry_id }] : r.candidates || [])
  }
}

// recs: one room, or a list of them. Without an answer in time they stay as they were, and load by game_id.
export async function fillEntryIds(recs, { post = pfsrd2.applyItemPost, wait = 4000 } = {}) {
  const bare = new Set()
  withIds(recs, null, (g) => void bare.add(g))
  if (!bare.size) return recs
  const missing = [...bare].filter((g) => !found.has(g))
  missing.forEach((g) => unanswered.add(g))
  if (missing.length && Date.now() >= quietUntil) {
    let timer
    const late = new Promise((_, no) => (timer = setTimeout(() => {
      quietUntil = Date.now() + 30_000
      no(new Error('resolve: no answer'))
    }, wait)))
    await Promise.race([ask(missing, post), late]).catch((e) => console.warn('entry ids not filled in:', e))
    clearTimeout(timer)
  }
  // Not when a late answer comes: the room already on the page still goes without.
  bare.forEach((g) => found.has(g) && unanswered.delete(g))
  return withIds(recs, null, entryFor)
}

// The same without asking: only the ids already known.
export const knownIds = (recs) => (found.size ? withIds(recs, null, entryFor) : recs)
