// 5aq5: the creature's loadout changes its stat block. At render time the printed gear
// is diffed against the loadout and the difference runs through 521-engine as equip and
// unequip steps, equips first, after the templates (521-architect
// encounter-lifecycle-bridge.md, "Gear in the stat block"). Display only: nothing is
// stored, so the ref's json and the lets-roll push are unchanged.
import { tag, apply, untagItems } from './engine.js'
import { gameIdOf } from './model.js'

const GEAR = new Set(['Weapons', 'Armor', 'Shields'])
const key = (obj, aonid) => `${obj}:${aonid}`

// The AoN links a catalog item answers to: its own and its other edition's (a
// Bestiary prints the legacy club, aonid 2; the remastered club links back to it).
export function itemKeys(doc) {
  const ks = [key(doc['game-obj'], doc.aonid)]
  const alt = doc.alternate_link
  if (alt?.aonid != null) ks.push(key(alt['game-obj'] || doc['game-obj'], alt.aonid))
  return ks
}

// A printed gear entry's base item link; rune links ride alongside it.
export const baseLink = (entry) => (entry.links || []).find((l) => GEAR.has(l['game-obj']))

// What to run on a tagged creature. items are the loadout's catalog docs (null when
// one didn't load). Each loadout weapon, armor or shield pairs with one printed entry
// by AoN link; the unpaired ones are equipped. Unpaired printed entries are unequipped
// only once the loadout was seeded from the printed gear: before that an empty
// loadout means "not set". A printed entry with no catalog link stays as printed.
// ponytail: pairs by base item only, so a loadout longsword matches a printed
// '+1 striking longsword' and the runes stay; compare runes when the seeding writes them.
export function planGear(creature, items, seeded) {
  const printed = creature.stat_block?.gear || []
  const open = printed.filter(baseLink)
  const equips = []
  for (const doc of items) {
    if (!doc || !GEAR.has(doc['game-obj'])) continue // potions, wands: not stat-block gear
    const keys = itemKeys(doc)
    const i = open.findIndex((g) => keys.includes(key(baseLink(g)['game-obj'], baseLink(g).aonid)))
    if (i >= 0) open.splice(i, 1)
    else equips.push(doc)
  }
  return {
    equips,
    unequips: seeded ? open : [],
    notLinked: seeded ? printed.filter((g) => !(g.links || []).length).map((g) => g.name) : [],
  }
}

// Run the plan. unequips are [{ entry, doc }], the doc being the printed item's
// catalog entry (the engine needs it to undo the item). Returns the creature, the
// patches in the rules API's shape (for highlighting), and notes for the GM.
export function runGear(tagged, equips, unequips) {
  let doc = tagged
  const notes = []
  let n = 0
  const step = (kind, params) => {
    const r = apply(doc, { kind, id: `gear${n++}`, on: true, v: 1, params })
    if (r.status !== 'applied') return r
    doc = r.creature
    return r
  }
  for (const item of equips) {
    const r = step('equip', { item })
    if (r.status !== 'applied') notes.push(`Couldn’t equip ${item.name}: ${r.reason}`)
  }
  for (const { entry, doc: item } of unequips) {
    const r = step('unequip', { item, target: `/stat_block/gear/@${entry.lab_id}` })
    if (r.status !== 'applied') notes.push(`Couldn’t take off ${entry.name}: ${r.reason}`)
  }
  const operations = changedOps(tagged, doc)
  return {
    creature: untagItems(doc),
    patches: operations.length ? { applied_patches: [{ change_category: 'gear', description: 'Equipment', operations }] } : null,
    notes,
  }
}

// Patch operations for what differs in `after`, with its paths. Array items are paired
// by lab_id where they have one: the engine's diff goes by index, so one Strike put in
// mid-list would mark every later action changed. Removed things have nothing to mark.
export function changedOps(before, after, path = '', out = []) {
  if (Array.isArray(after)) {
    const prev = Array.isArray(before) ? before : []
    const byId = new Map(prev.filter((x) => x?.lab_id !== undefined).map((x) => [x.lab_id, x]))
    after.forEach((x, i) => {
      const was = x?.lab_id !== undefined ? byId.get(x.lab_id) : prev[i]
      if (was === undefined) out.push({ op: 'add', path: `${path}/${i}`, value: x })
      else changedOps(was, x, `${path}/${i}`, out)
    })
  } else if (after !== null && typeof after === 'object') {
    if (before === null || typeof before !== 'object' || Array.isArray(before)) out.push({ op: 'replace', path, value: after })
    else
      for (const k of Object.keys(after)) {
        const p = `${path}/${k.replaceAll('~', '~0').replaceAll('/', '~1')}`
        if (!(k in before)) out.push({ op: 'add', path: p, value: after[k] })
        else changedOps(before[k], after[k], p, out)
      }
  } else if (before !== after) out.push({ op: 'replace', path, value: after })
  return out
}

// A printed entry's catalog doc, by its base link; prefers the creature's edition
// when the data API returns several. null when it resolves to nothing.
async function printedDoc(entry, edition, api) {
  const l = baseLink(entry)
  try {
    const r = await api.entryByAonid(l['game-obj'], l.aonid)
    const all = r.matches ? r.matches.map((m) => m.entry) : [r.entry]
    const e = all.find((x) => x.edition === edition) || all[0]
    return await api.entryFull(e.game_id)
  } catch {
    return null
  }
}

// The whole cascade: load the loadout's docs and the docs of printed gear to take
// off, then run. null when the loadout changes nothing and there is nothing to say.
export async function cascadeGear(creature, loadout, seeded, api) {
  const items = await Promise.all(
    (loadout || []).map((li) =>
      li.ref?.json ? li.ref.json : gameIdOf(li) ? api.entryFull(gameIdOf(li)).catch(() => null) : null,
    ),
  )
  const tagged = tag(creature, 'base')
  const plan = planGear(tagged, items, seeded)
  const notes = plan.notLinked.map((name) => `${name}: not linked to the catalog, left as printed`)
  const unequips = []
  for (const entry of plan.unequips) {
    const doc = await printedDoc(entry, creature.edition, api)
    if (doc) unequips.push({ entry, doc })
    else notes.push(`${entry.name}: not linked to the catalog, left as printed`)
  }
  if (!plan.equips.length && !unequips.length && !notes.length) return null
  const out = runGear(tagged, plan.equips, unequips)
  return { ...out, notes: [...notes, ...out.notes] }
}
