import { entryKey, fetchEligible, formatGp, itemPriceCp, packSize } from '@521studios/pfsrd2-display'
import { pfsrd2 } from './api/pfsrd2.js'
import { idsOf } from './ids.js'

// n5qd: adventures print composed items by name ("+1 striking pick", "scroll of
// mending"), which the catalog doesn't hold. searchBookItems is suggestItems plus rows
// for those. A composed row carries `compose`; bookItemLine turns a picked row into line
// fields, and ItemComposeView applies the runes or spell once the base item has loaded.

const TIERS = { greater: 1, major: 2 } // index into a rune's grades, lowest level first
const MAX_BASES = 5 // base items offered per search; each may cost an /eligible call per edition
const norm = (s) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[-\s]+/g, ' ').trim()
const title = (s) => s.replace(/(^|[\s-])([a-z])/g, (_, a, b) => a + b.toUpperCase())

// parseItemName reads a book name: { holder: 'scroll'|'wand', rest: spell name },
// { runes: { potency, fundamental: { name, tier } }, rest: property runes + base item },
// or null for a plain search.
export function parseItemName(q) {
  const text = q.trim().replace(/\s+/g, ' ')
  const held = text.match(/^(?:magic )?(scroll|wand)s? of (.{2,})$/i)
  if (held) return { holder: held[1].toLowerCase(), rest: held[2] }
  const runes = {}
  let rest = text.replace(/(^| )\+([1-3])(?= |$)/, (_, _sp, n) => {
    runes.potency = Number(n)
    return ' '
  })
  rest = rest.replace(/(^| )(?:(greater|major) )?(striking|resilient)(?= |$)/i, (_, _sp, tier, name) => {
    runes.fundamental = { name: name.toLowerCase(), tier: TIERS[tier?.toLowerCase()] ?? 0 }
    return ' '
  })
  rest = rest.replace(/\s+/g, ' ').trim()
  return (runes.potency || runes.fundamental) && rest.length >= 2 ? { runes, rest } : null
}

// resolveRunes finds the named runes among an item's /eligible ones, in the order they
// must be applied (potency makes the property slots): [{ entry_id, game_id, name, grade, price_cp }],
// or null when any of them can't go on this item.
export function resolveRunes(eligibility, { potency, fundamental, property = '' }) {
  const { fundamental: fund = [], property: props = [] } = eligibility?.runes || {}
  const graded = (rune, tier) => {
    const g = [...(rune?.grades || [])].sort((a, b) => a.level - b.level)[tier]
    return g ? { ...idsOf(rune), name: rune.name, grade: g.level, price_cp: g.price_cp ?? null } : null
  }
  const out = []
  // Exact names, so "Mythic Striking" never stands in for "Striking".
  if (potency) out.push(graded(fund.find((r) => /^(weapon|armor) potency$/.test(norm(r.name))), potency - 1))
  if (fundamental) out.push(graded(fund.find((r) => norm(r.name) === fundamental.name), fundamental.tier))
  let left = norm(property)
  while (left) {
    const [, word, after] = left.match(/^(greater|major) (.+)$/) || [null, null, left]
    const rune = props
      .filter((r) => `${after} `.startsWith(`${norm(r.name)} `))
      .sort((a, b) => norm(b.name).length - norm(a.name).length)[0]
    if (!rune) return null
    out.push(graded(rune, TIERS[word] ?? 0))
    left = after.slice(norm(rune.name).length).trim()
  }
  return out.every(Boolean) ? out : null
}

const lookupFailed = (e) => (console.warn('Book-name item search: a lookup failed', e), null)

// Each side of a legacy/remastered pair composed by `make` (null, or a failed lookup,
// drops that side).
async function bothEditions(row, makeRow) {
  const { alternate, ...main } = row
  const make = (r) => makeRow(r).catch(lookupFailed)
  const [a, b] = await Promise.all([make(main), alternate ? make(alternate) : null])
  if (a) return b ? { ...a, alternate: b } : a
  return b
}

async function runedRows({ runes, rest }, filters, api) {
  // "ghost touch whip": drop leading words until the rest names a weapon or armor; the
  // dropped words must then be property runes.
  const words = rest.split(' ')
  let bases = []
  let at = 0
  for (; at < words.length && !bases.length; at++) {
    const q = words.slice(at).join(' ')
    if (q.length < 2) break
    bases = (await api.suggestItems(q, filters)).filter((r) => r.type === 'weapons' || r.type === 'armor')
  }
  const property = words.slice(0, Math.max(at - 1, 0)).join(' ')
  const wants = { ...runes, property }
  const prefix = [
    runes.potency && `+${runes.potency}`,
    runes.fundamental && title(`${['', 'greater ', 'major '][runes.fundamental.tier]}${runes.fundamental.name}`),
    title(property.toLowerCase()),
  ].filter(Boolean).join(' ')
  // Property runes depend on the item (a bow can't be keen); the fundamental ones only on
  // its kind, so one lookup per kind and edition does.
  const lookups = new Map()
  const eligible = (r) => {
    const key = property ? entryKey(r) : `${r.type}/${r.edition}`
    if (!lookups.has(key)) lookups.set(key, fetchEligible({ get: api.templatesGet, itemGameId: entryKey(r) }))
    return lookups.get(key)
  }
  return Promise.all(bases.slice(0, MAX_BASES).map((row) => bothEditions(row, async (r) => {
    const found = resolveRunes(await eligible(r), wants)
    if (!found) return null
    const name = `${prefix} ${r.name}`
    const prices = [r.price_cp, ...found.map((f) => f.price_cp)]
    const cp = prices.every((p) => typeof p === 'number') ? prices.reduce((a, b) => a + b) : null
    return {
      ...r,
      name,
      level: Math.max(r.level ?? 0, ...found.map((f) => f.grade)),
      price: cp == null ? undefined : formatGp(cp),
      price_cp: cp ?? undefined,
      compose: { base: idsOf(r), name, runes: wants },
    }
  })))
}

async function heldSpellRows({ holder, rest }, filters, api) {
  const [holders, spells] = await Promise.all([api.suggestItems(`magic ${holder}`, filters), api.suggestSpells(rest)])
  const found = holders.find((h) => norm(h.name) === `magic ${holder}`)
  if (!found) return []
  const { alternate, ...main } = found
  const sides = [main, alternate].filter(Boolean)
  const item = await api.entryFull(entryKey(main)) // its variants carry the level and price per rank
  // Neither holds a cantrip, focus spell or ritual.
  const holdable = spells.filter((s) => !s.traits?.some((t) => ['Cantrip', 'Focus', 'Ritual'].includes(t)))
  return Promise.all(holdable.map((row) => bothEditions(row, async (s) => {
    const rank = rankVariant(item, s.level)
    if (!rank) return null
    const base = sides.find((h) => h.edition === s.edition) || main
    const name = `${title(holder)} of ${s.name}`
    const cp = rankPriceCp(item, s.level)
    return {
      ...idsOf(s), // the row's identity in the list; compose.base is the item picked
      name,
      type: base.type,
      level: rank.level,
      edition: s.edition,
      price: cp == null ? undefined : formatGp(cp),
      price_cp: cp ?? undefined,
      compose: { base: idsOf(base), name, spell: { ...idsOf(s), name: s.name, rank: s.level } },
    }
  })))
}

// The scroll's or wand's variant for a spell rank.
export const rankVariant = (item, rank) => (item?.stat_block?.variants || []).find((v) => v.spell_rank === rank)
export function rankPriceCp(item, rank) {
  const v = rank == null ? null : rankVariant(item, rank)
  return v ? itemPriceCp(item, v.name) : null
}

// The rank a scroll's or wand's named version holds; undefined for any other item, or none chosen.
export const versionRank = (item, variantName) =>
  variantName ? item?.stat_block?.variants?.find((v) => v.name === variantName)?.spell_rank : undefined

export const heldSpellRank = (item) => item?.stat_block?.spell_slots?.spell?.rank

// applyAtRank applies a spell to a scroll or wand at the chosen version's rank (rfvm). The
// API refuses (409) a rank below the spell's own and any rank for a cantrip; the spell then
// goes on at its own rank, so an odd choice of version never stops the GM.
export async function applyAtRank(apply, args, rank) {
  if (rank == null) return apply(args)
  try {
    return await apply({ ...args, rank })
  } catch (e) {
    if (e.status !== 409) throw e
    return apply(args)
  }
}

// reapplyStack puts a composed item's effects on its base again, in order, with a scroll's
// or wand's spell (price_mode 'set') held at the named version's rank. Each entry's
// `version` records which version that was. apply(args) is ItemComposeView's API call.
// With onRefused(entry, error), an effect the item can't take (409) is left out, not thrown.
export async function reapplyStack(base, entries, variantName, apply, onRefused) {
  const done = []
  for (const x of entries) {
    const res = await applyAtRank(
      apply,
      {
        item: done.length ? done[done.length - 1].item : base,
        effectGameId: entryKey(x.effect),
        grade: x.grade ?? undefined,
        // A material re-applies with its shield form and price mode, so the API
        // re-prices the card as it was composed (7r9w).
        form: x.form ?? undefined,
        price: x.price_mode === 'replace-base' ? 'replace' : undefined,
      },
      x.price_mode === 'set' ? versionRank(base, variantName) : undefined,
    ).catch((e) => {
      if (!onRefused || e.status !== 409) throw e
      onRefused(x, e)
    })
    if (!res) continue
    // `applied` labels the picker tag and the patches.
    done.push({ ...x, applied: res.applied || x.effect.name, item: res.item, patches: res.patches, version: variantName || '' })
  }
  return done
}

// applyNamed puts a row's `compose` runes or spell on its base item, one at a time, and
// returns ItemComposeView's stack. On a refusal, `error` is set and `stack` holds what
// went on before it. eligible() and apply(item, effect) are the API calls.
export async function applyNamed(base, want, { eligible, apply, isAlive }) {
  const stack = []
  try {
    const effects = want.spell
      ? [{ ...want.spell, price_cp: rankPriceCp(base, want.spell.rank), price_mode: 'set' }]
      : resolveRunes(await eligible(), want.runes)
    if (!effects) throw new Error("These runes don't fit this item.")
    for (const e of effects) {
      if (!isAlive()) break
      const res = await apply(stack.length ? stack[stack.length - 1].item : base, e)
      stack.push({
        effect: { ...idsOf(e), name: e.name },
        applied: res.applied || e.name,
        grade: e.grade ?? null,
        form: null,
        price_cp: e.price_cp,
        price_mode: e.price_mode || 'add',
        item: res.item,
        patches: res.patches,
      })
    }
  } catch (error) {
    return { stack, error }
  }
  return { stack, error: null }
}

export async function searchBookItems(q, filters = {}, api = pfsrd2) {
  const parsed = parseItemName(q)
  if (!parsed) return api.suggestItems(q, filters)
  // The level filter means the composed item's level, not its base's (a rapier is 0).
  const { levelMin, levelMax, ...others } = filters
  const inRange = (r) => (!levelMin || r.level >= Number(levelMin)) && (!levelMax || r.level <= Number(levelMax))
  const [plain, composed] = await Promise.all([
    api.suggestItems(q, filters),
    // The plain rows still show if composing fails.
    (parsed.holder ? heldSpellRows : runedRows)(parsed, others, api).catch(lookupFailed),
  ])
  return [...(plain || []), ...(composed || []).filter((r) => r && inRange(r))]
}

// The line fields for a picked search row. `_compose` is client-only: ItemComposeView
// applies it and clears it, and it is stripped before saving.
export function bookItemLine(row) {
  return {
    ref: idsOf(row.compose?.base || row),
    variant: row.matched_variant || '',
    _compose: row.compose,
  }
}

// 755a: a row's qty counts single pieces, but the books sell arrows in tens, so a picked
// item starts at a full pack unless the GM has set a qty. _packQty (the number filled in
// here) is client-only. A failed lookup still picks the item; the row then shows the error.
export async function pickedLine(row, qty) {
  const line = bookItemLine(row)
  const n = row.compose ? 1 : packSize(await pfsrd2.entryFull(entryKey(row)).catch(lookupFailed), line.variant || undefined)
  return { ...line, ...(n > 1 && qty === 1 ? { qty: n, _packQty: n } : {}) }
}

// The line fields for taking a row's item off; a pack size nobody changed goes with it.
export function noItem(line) {
  return { ref: { game_id: '' }, variant: '', ...(line._packQty ? { qty: line.qty === line._packQty ? 1 : line.qty, _packQty: undefined } : {}) }
}
