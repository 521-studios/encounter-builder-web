// 2f45: how a creature changed in Monster Lab differs from its book entry, as one layer for
// mergePatches. The Lab keeps the finished creature, not what each change did to it, so the
// two are compared. What was removed has no mark.
import { tag, diff } from '@521studios/monster-lab/engine'

// name: what the marks' tooltips say changed it.
export function bookMarks(book, creature, name) {
  const operations = diff(tag(book, 'base'), tag(creature, 'base')).filter((o) => o.op !== 'remove')
  return { template: { name }, patches: { applied_patches: [{ change_category: 'changes', operations }] } }
}
