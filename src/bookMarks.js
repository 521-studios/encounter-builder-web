// 2f45: how a creature changed in Monster Lab differs from its book entry, as one layer for
// mergePatches. The Lab keeps the finished creature, not what each change did to it, so the
// two are compared. What was removed has no mark.
import { tag, diff } from '@521studios/monster-lab/engine'

// The engine tells a list's items apart by name, but every Strike is named Melee or Ranged and
// spell ranks have no name. Without these, taking one off would mark the next one as changed.
const idOf = (v) => (v?.attack?.weapon ? `${v.name} ${v.attack.weapon}` : v?.subtype === 'spell_list' ? `rank ${v.level_text ?? v.level}` : null)
const tagged = (doc) => tag(JSON.parse(JSON.stringify(doc), (_, v) => (idOf(v) ? { ...v, lab_id: idOf(v) } : v)), 'base')

// name: what the marks' tooltips say changed it.
export function bookMarks(book, creature, name) {
  const operations = diff(tagged(book), tagged(creature)).filter((o) => o.op !== 'remove')
  return { template: { name }, patches: { applied_patches: [{ change_category: 'changes', operations }] } }
}
