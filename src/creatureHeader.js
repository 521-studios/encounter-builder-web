import { creatureLevel } from '@521studios/pfsrd2-display'

// Book-style collapsed-header fields for a monster line, read from its resolved
// pfsrd2 entry — the stat header the Paizo APs print before the full block:
//
//   {NAME} ({count})            CREATURE {level}
//   {Source book} {page}
//   Initiative {stat} {modifier}
//
// A derived (templated) ref carries the resolved creature snapshot in `ref.json`
// — its level, senses, and citation already reflect every applied template, so the
// collapsed header reads it directly and stays in step with the expanded stat block
// (which the library renders from the same resolved creature via creatureLevel). A
// snapshot that yields no readable level is treated as unusable and we fall back to
// the base `entry` (mirroring budget.js, which routes a null-level monster to
// `unknown`) rather than blanking the header. Pristine refs use the base entry plus
// the legacy elite/weak `adjustment` shift. Initiative is Perception-based: pfsrd2
// creatures carry no explicit initiative skill (0 of 4452 do), so — like the
// library's stat block — it comes from Perception. Returns nulls for fields the
// source doesn't supply (or when nothing has loaded yet).
export function creatureHeader(entry, monster = {}) {
  const snapshot = monster.ref?.json || null
  const snapLevel = snapshot ? creatureLevel(snapshot) : null
  const useSnapshot = snapLevel != null // trust the snapshot only when it resolves a level
  const c = useSnapshot ? snapshot : entry
  if (!c) return { level: null, source: null, initiative: null }

  let level
  if (useSnapshot) {
    // The snapshot's level already includes every applied template — no extra shift.
    level = snapLevel
  } else {
    // Base entry (pristine ref, or a fallback from an unusable snapshot) + the legacy
    // elite/weak adjustment shift.
    const base = creatureLevel(c)
    let shift = 0
    if (monster.adjustment === 'elite') shift = 1
    else if (monster.adjustment === 'weak') shift = -1
    level = base == null ? null : base + shift
  }

  // Mirror the library's shape tolerance (creatureLevel: entry.stat_block || entry),
  // so this works whether the source is a full entry or a bare creature.
  const sb = c.stat_block || c
  const source = citation(sb.sources || c.sources)

  const perc = sb.senses?.perception?.value
  const initiative = typeof perc === 'number' ? `Perception ${perc >= 0 ? '+' : ''}${perc}` : null

  return { level, source, initiative }
}

// The book + page of an element's first source ("Bestiary 102"), or null. 7bru: hazard
// and affliction lines cite their source like a creature line does.
export function citation(sources) {
  const src = (sources || [])[0]
  return src && src.name ? `${src.name}${src.page != null ? `\u00a0${src.page}` : ''}` : null // nbsp: the page never wraps alone
}

// syys (Devon, 2026-12-23: "prefix all"): every applied template goes before the
// name, the way the book titles a templated creature. Elite/Weak first, then the
// rest in the order applied: ELITE ZOMBIE OGRE. A pristine ref's legacy adjustment
// counts as Elite/Weak; a derived ref's Mods win (as in budget.js). GM overrides
// carry no template_name, so they never show. Repeats show once.
const ADJ = /^(elite|weak)$/i
export function templateWords(monster = {}) {
  const ref = monster.ref || {}
  const names =
    ref.base || ref.modifications?.length
      ? (ref.modifications || []).map((m) => String(m?.template_name || (m?.kind === 'template' && m.params?.name) || '').trim()).filter(Boolean)
      : monster.adjustment === 'elite' ? ['Elite'] : monster.adjustment === 'weak' ? ['Weak'] : []
  const seen = new Set()
  const uniq = names.filter((n) => !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
  return [...uniq.filter((n) => ADJ.test(n)), ...uniq.filter((n) => !ADJ.test(n))]
}

// The name with its template words in front, skipping any the name already
// starts with (a snapshot already named "Elite Ogre").
export function withTemplates(name, monster) {
  const words = templateWords(monster)
  if (!name || !words.length) return name
  // Strip template words the name already leads with, then put them all back in order.
  let base = name
  for (let hit = true; hit; ) {
    hit = false
    for (const w of words) {
      if (base.toLowerCase().startsWith(w.toLowerCase() + ' ')) {
        base = base.slice(w.length + 1)
        hit = true
      }
    }
  }
  return `${words.join(' ')} ${base}`
}

// A creature handed over from Monster Lab (monster-lab.md §6): its json carries a
// `lab` link (scratch), or its Mods use the spec shape `{kind, …}` that only the Lab
// writes (EB writes the legacy {template_game_id}). Its title is the name the Lab
// gave it (Devon, 2026-12-23), not one composed from the templates.
export function fromMonsterLab(ref = {}) {
  return Boolean(ref.json?.lab) || (ref.modifications || []).some((m) => m && typeof m.kind === 'string')
}

// Whether the Lab gave the creature a name of its own: it keeps one as a Mod (94yz). A
// creature that was only changed keeps its book's name, so it reads and cites like the book.
export const namedInLab = (ref = {}) => fromMonsterLab(ref) && (!ref.base || (ref.modifications || []).some((m) => m?.kind === 'set' && m.params?.target === '/name'))

// The row's title before any GM nickname: the Lab's own name, else the book name
// with its template words in front.
export function rowName(bookName, monster = {}) {
  const ref = monster.ref || {}
  const labName = fromMonsterLab(ref) && (!monster.lab_record || namedInLab(ref)) && (ref.json?.name || ref.json?.stat_block?.name)
  return labName || withTemplates(bookName, monster)
}
