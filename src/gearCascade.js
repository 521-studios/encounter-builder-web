// 5aq5: the creature's loadout changes its stat block. At render time the printed gear
// is diffed against the loadout and the difference runs through 521-engine as equip and
// unequip steps, after the templates (521-architect
// encounter-lifecycle-bridge.md, "Gear in the stat block"). Display only: nothing is
// stored, so the ref's json and the lets-roll push are unchanged.
import { tag, apply, untagItems, diff } from '@521studios/monster-lab/engine'
import { entryKey } from '@521studios/pfsrd2-display'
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
// One suit of armor and one shield are worn, the first in the loadout: when that one isn't
// printed it is in `worn`, to go on in place of the printed one, and later ones don't pair.
// ponytail: pairs by base item only, so a loadout longsword matches a printed
// '+1 striking longsword' and the runes stay; compare runes when the seeding writes them.
export function planGear(creature, items, seeded) {
  const printed = creature.stat_block?.gear || []
  const open = printed.filter(baseLink)
  const equips = []
  const worn = new Map() // Armor or Shields -> its first loadout item, null when that one is printed
  for (const doc of items) {
    const kind = doc?.['game-obj']
    if (!GEAR.has(kind)) continue // didn't load, or a potion or wand: not stat-block gear
    const keys = itemKeys(doc)
    const i = worn.get(kind) ? -1 : open.findIndex((g) => keys.includes(key(baseLink(g)['game-obj'], baseLink(g).aonid)))
    if (kind !== 'Weapons' && !worn.has(kind)) worn.set(kind, i >= 0 ? null : doc)
    if (i >= 0) open.splice(i, 1)
    else equips.push(doc)
  }
  return {
    equips,
    worn: [...worn.values()].filter(Boolean),
    unequips: seeded ? open : [],
    notLinked: seeded ? printed.filter((g) => !(g.links || []).length).map((g) => g.name) : [],
  }
}

// Run the plan. Equips go first, because a new Strike is based on a printed one, and because
// swapping a shield keeps the creature's own Shield Block, which taking it off would remove.
// unequips are [{ entry, doc }], the doc being the printed item's catalog entry (the engine
// needs it to undo the item). swaps is a Map from an armor or shield in equips to the
// printed [{ entry, doc }] it may take the place of. docOf gives a printed entry's catalog
// doc. Returns the creature, the patches in the rules API's shape (for highlighting), and
// notes for the GM.
export function runGear(tagged, equips, unequips, swaps, docOf) {
  let doc = tagged
  const notes = []
  const steps = [] // the ones that applied, for Monster Lab's editor to draw (94yz)
  const swapped = new Set() // printed entries
  let n = 0
  const step = (kind, params) => {
    const r = apply(doc, { kind, id: `gear${n++}`, on: true, v: 1, params })
    if (r.status !== 'applied') return r
    doc = r.creature
    steps.push({ kind, params })
    return r
  }
  // 88jq: a creature can print two suits, and its AC counts one. To take one off the engine
  // needs the catalog entry of each other suit still on.
  const worn = (item, off) => {
    if (item['game-obj'] !== 'Armor') return {}
    const others = doc.stat_block.gear
      .filter((g) => g.lab_id !== off.lab_id && baseLink(g)?.['game-obj'] === 'Armor')
      .map((g) => [g.lab_id, docOf(g) || equips.find((d) => itemKeys(d).includes(key('Armor', baseLink(g).aonid)))])
      .filter(([, d]) => d)
    return others.length ? { worn: Object.fromEntries(others) } : {}
  }
  const unequip = ({ entry, doc: item }) => step('unequip', { item, target: `/stat_block/gear/@${entry.lab_id}`, ...worn(item, entry) })
  // Put an item on in place of whatever the engine says is in the way, by name: a creature can
  // print two suits, and the data links religious symbols as Armor, which are not in the way.
  // All or nothing: returns the engine's reason when it can't.
  const equip = (item) => {
    const before = doc
    const had = steps.length
    const off = []
    let r = step('equip', { item })
    while (r.status !== 'applied') {
      const { reason } = r
      const inWay = (swaps.get(item) || []).find((p) => !off.includes(p) && reason.includes(` already has ${p.entry.name};`))
      const held = doc
      const heldSteps = steps.length
      const taken = inWay && unequip(inWay)
      if (taken?.status !== 'applied') {
        doc = before
        steps.length = had
        return taken?.reason || reason
      }
      off.push(inWay)
      r = step('equip', { item })
      if (r.status !== 'applied') continue
      doc = held
      steps.length = heldSteps
      r = step('equip', { item, replaces: inWay.entry.lab_id, replaced: inWay.doc })
    }
    if (off.length) notes.push(`${item.name} replaces ${off.map((p) => p.entry.name).join(' and ')}`)
    off.forEach((p) => swapped.add(p.entry))
    return null
  }
  for (const item of equips) {
    const reason = equip(item)
    if (reason) notes.push(`Couldn’t add ${item.name}: ${plain(reason)}`)
  }
  for (const u of unequips) {
    if (swapped.has(u.entry)) continue
    const r = unequip(u)
    if (r.status !== 'applied') notes.push(`Couldn’t take off ${u.entry.name}: ${plain(r.reason)}`)
  }
  // 2303: a swap leaves the Strike of a weapon attached to the old shield (its boss or spikes).
  const strikes = (doc.stat_block?.offense?.offensive_actions || []).map((a) => a.attack?.weapon?.toLowerCase())
  for (const entry of swapped)
    for (const l of entry.links)
      if (GEAR.has(l['game-obj']) && strikes.includes(l.name.toLowerCase()))
        notes.push(`${entry.name} came off, but its ${l.name} attack is still listed`)
  // The engine's diff pairs tagged items by lab_id (n5xn). A remove's path names a
  // place in the block before it, so marking it would mark whatever now sits there.
  const operations = diff(tagged, doc).filter((o) => o.op !== 'remove')
  return {
    creature: untagItems(doc),
    patches: operations.length ? { applied_patches: [{ change_category: 'gear', description: 'Equipment', operations }] } : null,
    notes,
    steps,
    remap: (groups) => remapGroups(groups, tagged, doc),
  }
}

// The engine's reasons in the GM's words where they use ours.
const plain = (reason) => String(reason).replace('has no weapon modes', 'has no attack in the rules data').replace(/; take it off first, or swap it with replaces$/, '').replace(/, and its AC counts one suit: .*$/, ', which isn’t in the rules data or didn’t load')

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
// when the data API returns several. null when the rules data has none, undefined when
// the lookup failed.
async function printedDoc(link, edition, api) {
  try {
    const r = await api.entryByAonid(link['game-obj'], link.aonid)
    const all = r.matches ? r.matches.map((m) => m.entry) : [r.entry]
    const e = all.find((x) => x.edition === edition) || all[0]
    return e ? await api.entryFull(entryKey(e)) : null
  } catch (err) {
    if (err.status === 404) return null
    console.warn(`printed item ${key(link['game-obj'], link.aonid)} not loaded:`, err)
    return undefined
  }
}

// The async half: the catalog docs the cascade needs. items: one per loadout row,
// null when it didn't load; printed: base link -> printedDoc's answer for each printed
// weapon, armor or shield that may come off: any once the loadout is seeded, before that
// only armor or shields the loadout has one of.
export async function loadGearDocs(creature, loadout, seeded, api) {
  const rows = loadout || []
  const items = await Promise.all(
    rows.map((li) => (li.ref?.json ? li.ref.json : gameIdOf(li) ? api.entryFull(gameIdOf(li)).catch(() => null) : null)),
  )
  const failed = rows.filter((li, i) => (li.ref?.json || gameIdOf(li)) && !items[i]).length
  const printed = new Map()
  const mayComeOff = (l) => seeded || (l['game-obj'] !== 'Weapons' && items.some((d) => d?.['game-obj'] === l['game-obj']))
  for (const g of creature.stat_block?.gear || []) {
    const l = baseLink(g)
    if (l && mayComeOff(l) && !printed.has(key(l['game-obj'], l.aonid))) printed.set(key(l['game-obj'], l.aonid), await printedDoc(l, creature.edition, api))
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
  const notes = docs.failed ? [`Some equipment didn’t load, so ${hold ? 'the printed gear is shown as printed' : 'it wasn’t added to the stat block'}`] : []
  notes.push(...plan.notLinked.map((name) => `${name}: not in the rules data, shown as printed`))
  const docOf = (entry) => docs.printed.get(key(baseLink(entry)['game-obj'], baseLink(entry).aonid))
  const unequips = []
  for (const entry of plan.unequips) {
    const doc = docOf(entry)
    if (doc) unequips.push({ entry, doc })
    else notes.push(`${entry.name}: ${doc === null ? 'not in the rules data' : 'didn’t load'}, shown as printed`)
  }
  if (!plan.equips.length && !unequips.length && !notes.length) return null
  const printed = (tagged.stat_block?.gear || []).filter(baseLink).map((entry) => ({ entry, doc: docOf(entry) }))
  const swaps = new Map(hold ? [] : plan.worn.map((item) => [item, printed.filter((p) => p.doc && baseLink(p.entry)['game-obj'] === item['game-obj'])]))
  const out = runGear(tagged, plan.equips, unequips, swaps, docOf)
  return { ...out, notes: [...notes, ...out.notes] }
}

// 94yz: the loadout row that a gear line or a Strike (as the stat block has it) comes from, or -1.
// items: loadGearDocs' docs, one per row.
export function loadoutIndex(entry, items) {
  const names = [entry?.name, entry?.attack?.weapon].filter(Boolean).map((n) => n.toLowerCase())
  const links = (entry?.links || []).map((l) => key(l['game-obj'], l.aonid))
  const linked = items.findIndex((d) => d && GEAR.has(d['game-obj']) && itemKeys(d).some((k) => links.includes(k)))
  return linked >= 0 ? linked : items.findIndex((d) => d?.name && names.some((n) => n.includes(d.name.toLowerCase())))
}

// Both halves at once (tests, and any caller with no render loop).
export async function cascadeGear(creature, loadout, seeded, api) {
  return cascade(creature, await loadGearDocs(creature, loadout, seeded, api))
}
