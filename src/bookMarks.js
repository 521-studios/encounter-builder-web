// 2f45: how a creature changed in Monster Lab differs from its book entry, as one layer for
// mergePatches. The Lab keeps the finished creature, not what each change did to it, so the
// two are compared. What was removed has no mark.
import { tag, diff } from '@521studios/monster-lab/engine'

// The engine tells a list's items apart by name, but every Strike is named Melee or Ranged and
// spell ranks have no name. Without these, taking one off would mark the next one as changed.
function idOf(v) {
  if (v?.attack?.weapon) return `${v.name} ${v.attack.weapon}`
  if (v?.subtype === 'spell_list') return `rank ${v.level_text} ${Boolean(v.cantrips)} ${Boolean(v.constant)}`
  return null
}
const tagged = (doc) => tag(JSON.parse(JSON.stringify(doc), (_, v) => (idOf(v) ? { ...v, lab_id: idOf(v) } : v)), 'base')

// diff pairs a list by position when its ids are out of the book's order, as when jaws are
// swapped for other jaws, which go last. One that's out of order counts as new instead.
function asNew(was, now) {
  if (Array.isArray(was) && Array.isArray(now)) {
    let last = -1
    for (const item of now) {
      const at = item?.lab_id ? was.findIndex((x) => x?.lab_id === item.lab_id) : -1
      if (at > last) asNew(was[(last = at)], item)
      else if (at >= 0) item.lab_id = `new ${item.lab_id}`
    }
  } else if (was && now && typeof was === 'object' && typeof now === 'object') {
    for (const k of Object.keys(now)) asNew(was[k], now[k])
  }
  return now
}

// name: what the marks' tooltips say changed it.
export function bookMarks(book, creature, name) {
  const was = tagged(book)
  const operations = diff(was, asNew(was, tagged(creature))).filter((o) => o.op !== 'remove')
  return { template: { name }, patches: { applied_patches: [{ change_category: 'changes', operations }] } }
}
