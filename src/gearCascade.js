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
    if (r.status !== 'applied') notes.push(`Couldn’t add ${item.name}: ${plain(r.reason)}`)
  }
  for (const { entry, doc: item } of unequips) {
    const r = step('unequip', { item, target: `/stat_block/gear/@${entry.lab_id}` })
    if (r.status !== 'applied') notes.push(`Couldn’t take off ${entry.name}: ${plain(r.reason)}`)
  }
  const operations = changedOps(tagged, doc)
  return {
    creature: untagItems(doc),
    patches: operations.length ? { applied_patches: [{ change_category: 'gear', description: 'Equipment', operations }] } : null,
    notes,
    remap: (groups) => remapGroups(groups, tagged, doc),
  }
}

// The engine's reasons in the GM's words where they use ours.
const plain = (reason) => String(reason).replace('has no weapon modes', 'has no attack in the rules data')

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

// Earlier layers' patch paths (templates, overrides) point into the block before the
// gear. Re-point them at the same items after it, by lab_id, so a Strike put in
// mid-list doesn't move their highlights; an op whose item came off is dropped.
// Appends (/-) are made explicit first, against the block before the gear.
export function remapGroups(groups, before, after) {
  if (!groups) return groups
  const appends = {}
  for (const g of groups) for (const o of g.operations || []) if (o.path?.endsWith('/-')) appends[o.path.slice(0, -2)] = (appends[o.path.slice(0, -2)] || 0) + 1
  const next = {}
  const explicit = (p) => {
    if (!p.endsWith('/-')) return p
    const a = p.slice(0, -2)
    next[a] ??= (walk(before, a)?.length ?? 0) - appends[a]
    return `${a}/${next[a]++}`
  }
  return groups.map((g) => ({
    ...g,
    operations: (g.operations || []).flatMap((o) => {
      const p = o.path && remapPath(explicit(o.path), before, after)
      return p ? [{ ...o, path: p }] : []
    }),
  }))
}

const unescape = (seg) => seg.replaceAll('~1', '/').replaceAll('~0', '~')
const walk = (doc, path) => path.split('/').slice(1).reduce((v, seg) => (v == null ? v : v[Array.isArray(v) ? Number(seg) : unescape(seg)]), doc)

// A JSON pointer into `before`, as the pointer to the same place in `after`, or null.
export function remapPath(path, before, after) {
  let b = before
  let a = after
  let out = ''
  for (const seg of path.split('/').slice(1)) {
    if (b == null || a == null) return null
    if (Array.isArray(b)) {
      const item = b[Number(seg)]
      const j = item?.lab_id !== undefined ? (Array.isArray(a) ? a.findIndex((x) => x?.lab_id === item.lab_id) : -1) : Number(seg)
      if (j < 0) return null
      out += `/${j}`
      b = item
      a = a[j]
    } else {
      out += `/${seg}`
      b = b[unescape(seg)]
      a = a[unescape(seg)]
    }
  }
  return out
}

// A printed entry's catalog doc, by its base link; prefers the creature's edition
// when the data API returns several. null when it resolves to nothing.
async function printedDoc(link, edition, api) {
  try {
    const r = await api.entryByAonid(link['game-obj'], link.aonid)
    const all = r.matches ? r.matches.map((m) => m.entry) : [r.entry]
    const e = all.find((x) => x.edition === edition) || all[0]
    return await api.entryFull(e.game_id)
  } catch {
    return null
  }
}

// The async half: the catalog docs the cascade needs. items: one per loadout row,
// null when it didn't load; printed: base link -> doc (or null) for each printed
// weapon, armor or shield, fetched only once the loadout is seeded.
export async function loadGearDocs(creature, loadout, seeded, api) {
  const rows = loadout || []
  const items = await Promise.all(
    rows.map((li) => (li.ref?.json ? li.ref.json : gameIdOf(li) ? api.entryFull(gameIdOf(li)).catch(() => null) : null)),
  )
  const failed = rows.filter((li, i) => (li.ref?.json || gameIdOf(li)) && !items[i]).length
  const printed = new Map()
  if (seeded)
    for (const g of creature.stat_block?.gear || []) {
      const l = baseLink(g)
      if (l && !printed.has(key(l['game-obj'], l.aonid))) printed.set(key(l['game-obj'], l.aonid), await printedDoc(l, creature.edition, api))
    }
  return { items, failed, printed, seeded: Boolean(seeded) }
}

// The sync half: the loadout over the creature, from loadGearDocs' docs. null when
// nothing changes and there is nothing to say. A loadout row that didn't load could
// be any printed item, so then nothing printed comes off.
export function cascade(creature, docs) {
  const hold = docs.seeded && docs.failed > 0
  const tagged = tag(creature, 'base')
  const plan = planGear(tagged, docs.items, docs.seeded && !hold)
  const notes = hold ? ['Some equipment didn’t load, so the printed gear is shown as printed'] : []
  notes.push(...plan.notLinked.map((name) => `${name}: not in the rules data, shown as printed`))
  const unequips = []
  for (const entry of plan.unequips) {
    const l = baseLink(entry)
    const doc = docs.printed.get(key(l['game-obj'], l.aonid))
    if (doc) unequips.push({ entry, doc })
    else notes.push(`${entry.name}: not in the rules data, shown as printed`)
  }
  if (!plan.equips.length && !unequips.length && !notes.length) return null
  const out = runGear(tagged, plan.equips, unequips)
  return { ...out, notes: [...notes, ...out.notes] }
}

// Both halves at once (tests, and any caller with no render loop).
export async function cascadeGear(creature, loadout, seeded, api) {
  return cascade(creature, await loadGearDocs(creature, loadout, seeded, api))
}
