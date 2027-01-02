import { partyFields } from './party.js'
import { rowName } from './creatureHeader.js'
import { refGameId } from './ids.js'
import { nameWithout } from './entryIds.js'
import { same } from './mergeLate.js'
import { fork } from './revs.js'

// Enum values mirroring encounter-builder-api's model (internal/model/model.go).
// The API validates + normalizes these, so the UI just offers the valid choices.
export const ADJUSTMENTS = ['none', 'elite', 'weak']
export const SALE_CLASSES = ['normal', 'pure_treasure']
export const TREASURE_STATES = ['intact', 'consumed', 'destroyed', 'left_behind']
// Why loot doesn't move to the party at close-out (we5k.2.5): the non-intact states.
export const EXCLUSION_REASONS = ['consumed', 'destroyed', 'left_behind']
export const EXCLUSION_REASON_LABELS = { consumed: 'consumed', destroyed: 'destroyed', left_behind: 'left behind' }
export const POOL_NOT_FOUND_NOTE = 'pool not found'

// value_tiers keys, best first.
export const DEGREES = [
  ['crit_success', 'critical success'],
  ['success', 'success'],
  ['failure', 'failure'],
  ['crit_failure', 'critical failure'],
]

// How many of a treasure line move to the party at release. Mirrors the API's
// TreasureLine.Moving: qty_moving (capped at qty) when set, else all of an
// intact line and none of a pruned one.
export function treasureMoving(t) {
  const qty = Number(t?.qty) || 0
  if (t?.qty_moving != null) return Math.max(0, Math.min(Number(t.qty_moving) || 0, qty))
  return !t?.state || t.state === 'intact' ? qty : 0
}

// 77l2: every creature on the encounter's monster lines, keyed like kills and the
// lets-roll push ("<item id>:<n>"), labelled "Mitflit #2" (or just the name for a
// lone creature). nameOf(item) names a monster content item.
export function creatures(content, nameOf = () => 'monster') {
  const out = []
  for (const c of content || []) {
    if (c.type !== 'monster' || !c.monster) continue
    const n = Math.max(1, Math.floor(Number(c.monster.count)) || 1)
    const name = nameOf(c)
    for (let i = 1; i <= n; i++) out.push({ key: `${c.id}:${i}`, label: n > 1 ? `${name} #${i}` : name })
  }
  return out
}

// A monster line's title, the one place it's composed (syys): the GM's typed name,
// else the Lab's name or the templated book name (ELITE ZOMBIE OGRE), else that its entry isn't here (on0km: never its id). noun: what the line holds.
export function monsterTitle(m = {}, entryOf, noun = 'creature') {
  const gid = gameIdOf(m)
  const book = entryOf?.(gid)?.name || m.ref?.json?.name || m.ref?.json?.stat_block?.name || ''
  return m.nickname?.trim() || rowName(book, m) || (gid && nameWithout(gid, noun))
}

// A creature, hazard or affliction item's display name: monsterTitle, else 'monster'.
export function creatureName(item, entryOf) {
  return monsterTitle(item?.monster, entryOf, item?.type === 'monster' ? 'creature' : item?.type) || 'monster'
}

// Mirrors the API's Encounter.Moving (77l2): unless the GM set qty_moving, gear
// from a creature that wasn't killed stays behind. A from_creature that no longer
// names a creature is ignored (the line moves as ordinary treasure).
export function gearLeftBehind(t, content, kills) {
  if (t?.qty_moving != null || !t?.from_creature) return false
  return creatures(content).some((c) => c.key === t.from_creature) && !kills?.[t.from_creature]?.killed
}

// A coin drop's value in copper.
export function coinCp(coin) {
  const n = (k) => Number(coin?.[k]) || 0
  return n('cp') + 10 * n('sp') + 100 * n('gp') + 1000 * n('pp')
}

// Room/area type. `combat` (default) is the builder's original unit and the only
// type with a treasure target; see hasThreat for the ones with a difficulty band.
export const ROOM_TYPES = ['combat', 'hazard', 'haunt', 'exploration', 'social', 'knowledge', 'empty']
export const ROOM_TYPE_LABELS = {
  combat: 'Combat',
  hazard: 'Hazard',
  haunt: 'Haunt',
  exploration: 'Exploration',
  social: 'Social',
  knowledge: 'Knowledge',
  empty: 'Empty',
}
// Encounter lifecycle (we5k.2.1): prepared → executing → complete → released.
// Non-combat encounters skip executing; skipped closes out one the party never
// ran. Rows saved before the lifecycle say draft/run; read those as
// prepared/executing.
export const STATUSES = ['prepared', 'executing', 'complete', 'skipped', 'released']
// Closed out: complete, skipped, or past that (released). What rollups count as done.
export function isDone(status) {
  const s = canonicalStatus(status)
  return s === 'complete' || s === 'skipped' || s === 'released'
}
export function canonicalStatus(status) {
  if (!status || status === 'draft') return 'prepared'
  if (status === 'run') return 'executing'
  return status
}
// A chapter's progress: [status, count] in lifecycle order, zero counts dropped.
export function statusRollup(encounters) {
  const counts = Object.create(null) // statuses are server strings; no prototype keys
  for (const e of encounters) {
    const s = canonicalStatus(e.status)
    counts[s] = (counts[s] || 0) + 1
  }
  return [...STATUSES, ...Object.keys(counts).filter((s) => !STATUSES.includes(s))]
    .filter((s) => counts[s])
    .map((s) => [s, counts[s]])
}

export function isCombatRoom(roomType) {
  return !roomType || roomType === 'combat'
}

// 0gok: room types whose challenges add up to a threat, as the books print one on
// hazard and haunt rooms too. Only a combat room also gets a treasure target.
export function hasThreat(roomType) {
  return isCombatRoom(roomType) || roomType === 'hazard' || roomType === 'haunt'
}

// ztiq: does this encounter already use a dungeon tool (chapter, room type, exits,
// preconditions, repeats, room map)? If so the editor shows them; a one-off doesn't.
export function usesRoomTools(enc) {
  return Boolean(
    enc.chapter_id ||
      !isCombatRoom(enc.room_type) ||
      enc.exits?.length ||
      enc.preconditions?.length ||
      (enc.repeats || '').trim() ||
      enc.map_image ||
      enc.map_region,
  )
}
// Display label for a room type, falling back to the raw value for an unknown one
// (e.g. a type added server-side the client doesn't know yet).
export function roomTypeLabel(roomType) {
  return ROOM_TYPE_LABELS[roomType] || roomType
}

// Non-treasure reward kinds (informational — no gp/XP effect, unlike treasure/XP awards).
export const REWARD_KINDS = ['information', 'ritual', 'ally', 'item']
export const REWARD_KIND_LABELS = {
  information: 'Information',
  ritual: 'Ritual',
  ally: 'Ally',
  item: 'Item',
}

// Coin denominations, high-to-low for display.
export const CURRENCIES = ['pp', 'gp', 'sp', 'cp']

// _key is a client-only stable React key (line objects have no server id). It's
// stripped before sending to the API (which rejects unknown fields). withKey()
// stamps loaded lines the same way.
export function withKey(line) {
  return { ...line, _key: crypto.randomUUID() }
}

// gql1.2.1: pfsrd2 files poisons as equipment, their affliction under stat_block
// (level and traits beside it). Lift that into the flat curse/disease shape the line
// and AfflictionStatBlock read: { name, affliction: { affliction_type, level, ... } }.
export function afflictionEntry(entry) {
  const sb = entry?.stat_block
  if (!sb?.affliction) return entry
  return { ...entry, affliction: { affliction_type: 'poison', level: sb.level, traits: sb.traits, ...sb.affliction, name: entry.name } }
}

// gql1.8: the API's answer to a save may carry gear lines it added (one per creature
// for loadout items added since the last save). Returns cur with them inserted where
// the API put them (before the first pool header), keyed for the editor, or null
// when there are none.
export function adoptAddedLines(cur, saved = []) {
  const have = new Set(cur.map((c) => c.id))
  const added = saved.filter((c) => c.type === 'treasure' && !have.has(c.id))
  if (!added.length) return null
  const at = cur.findIndex((c) => c.type === 'pool')
  const i = at < 0 ? cur.length : at
  return [...cur.slice(0, i), ...added.map((c) => ({ ...c, treasure: withKey(c.treasure) })), ...cur.slice(i)]
}

export function stripKey({ _key, ...rest }) {
  return rest
}

// Stamp a server encounter's lines with stable client keys (the server has no
// per-line ids); the keys are stripped again before save.
// A treasure pool groups loot by where it's found (a first-class entity so it can
// carry its own GM markdown description + an optional discovery gate). Every
// encounter with treasure keeps at least a default pool; `id` is the stable,
// persisted handle lines reference via pool_id.
export function emptyPool(name = '') {
  return { id: crypto.randomUUID(), name, description: '', gate: null }
}

export function keyed(e) {
  // Migrate every legacy source into the single ordered content list, giving each
  // payload the React keys its inline editor needs (a monster's loadout, treasure lines);
  // the content ITEM's stable id is the list-row key.
  const keyedMonster = (m) => ({ ...m, loadout: (m?.loadout || []).map(withKey) })
  const content = migrateContent(e).map((c) => {
    if (c.type === 'monster' || c.type === 'hazard' || c.type === 'affliction') return { ...c, monster: keyedMonster(c.monster) }
    // i8je: a table's rows and their creatures have no ids either; a late change finds them by key.
    if (c.type === 'table') return { ...c, table: { ...c.table, rows: (c.table?.rows || []).map((r) => withKey(r.monster ? { ...r, monster: withKey(keyedMonster(r.monster)) } : r)) } }
    if (c.type === 'treasure') return { ...c, treasure: withKey(c.treasure || {}) }
    return c
  })
  return { ...fork(e), content, exits: (e.exits || []).map(withKey), preconditions: (e.preconditions || []).map(withKey) }
}

// gameIdOf resolves a monster/treasure line's content game_id — the single rule
// both persistence (hasRef) and rendering (MonsterLine/TreasureLine) share, so
// they can't drift: the entry id, else the game_id (ids.js). '' when the row is still
// being filled.
export function gameIdOf(line) {
  return refGameId(line?.ref)
}

// gql1.7: a line's stat block: the catalog entry for its game_id, or for a custom
// line (no catalog id) the block it carries in ref.json.
export function lineEntry(line, entryOf) {
  const gid = gameIdOf(line)
  if (!gid) return line?.ref?.json || null
  return (entryOf && entryOf(gid)) || null
}

// gql1.7 PR 2: a GM-written stat block (content-ref.md "Fully custom blocks"): pfsrd2-
// shaped like catalog data, with no game-id/aonid and sources []. "Custom" is a ref
// with json and no entry_id, game_id or base; there is no marker. The editor writes only the
// fields below (PR 3 pastes whole blocks); every other field is kept on each edit.
const SECTION = { monster: 'stat_block', hazard: 'hazard', affliction: 'affliction' }
const CUSTOM_PATHS = {
  monster: { level: ['stat_block', 'creature_type', 'level'], hp: ['stat_block', 'defense', 'hitpoints', 0, 'hp'] },
  hazard: { level: ['hazard', 'level'], complexity: ['hazard', 'complexity'] },
  affliction: { level: ['affliction', 'level'], affliction_type: ['affliction', 'affliction_type'] },
}
export function customBlock(kind) {
  if (kind === 'hazard')
    return { 'game-obj': 'Hazards', type: 'hazard', name: '', schema_version: 1.0, sources: [], hazard: { type: 'stat_block_section', subtype: 'hazard', name: '' } }
  if (kind === 'affliction')
    return {
      'game-obj': 'Diseases', type: 'affliction', name: '', schema_version: 1.0, sources: [],
      affliction: { type: 'stat_block_section', subtype: 'affliction', name: '', affliction_type: 'disease' },
    }
  return { 'game-obj': 'Monsters', type: 'creature', name: '', schema_version: 1.4, sources: [], stat_block: { type: 'stat_block', name: '' } }
}
export function isCustomRef(ref) {
  return Boolean(ref?.json) && !ref.entry_id && !ref.game_id && !ref.base
}
function getIn(o, path) {
  return path.reduce((v, k) => (v == null ? undefined : v[k]), o)
}
// Copy along the path only, so fields the editor doesn't know survive.
function setIn(o, [k, ...rest], value) {
  const cur = o ?? (typeof k === 'number' ? [] : {})
  const next = Array.isArray(cur) ? [...cur] : { ...cur }
  if (rest.length) next[k] = setIn(cur[k], rest, value)
  else if (value === undefined) delete next[k]
  else next[k] = value
  return next
}
export function customField(json, kind, field) {
  return field === 'name' ? json?.name : getIn(json, CUSTOM_PATHS[kind][field])
}
// l5qvq: a homebrew creature's own text is the section called what the creature is, which the
// stat block draws without a heading; else one with no name.
const sectionsOf = (json) => (Array.isArray(json?.sections) ? json.sections : []) // a pasted block has what it has
function ownText(json) {
  const prose = sectionsOf(json).filter((s) => s && s.subtype !== 'sidebar')
  return prose.find((s) => (s.name || '') === (json.name || '')) || prose.find((s) => !s.name)
}
// own goes first, so it's still the one found when a name being typed is, for a letter, another
// section's. An empty one is kept only while another would be taken for it.
function withOwnText(json, name, { text, ...had } = {}) {
  const was = ownText(json)
  const { sections: _, ...rest } = json // eslint-disable-line no-unused-vars
  const others = sectionsOf(json).filter((s) => s !== was)
  const own = { type: 'section', ...had, name, ...(text ? { text } : {}) }
  const keep = Object.keys(own).length > 2 || ownText({ name, sections: others })
  const sections = keep ? [own, ...others] : others
  return { ...rest, name, ...(sections.length ? { sections } : {}) }
}
export const creatureText = (json) => {
  const text = ownText(json)?.text
  return typeof text === 'string' ? text : ''
}
export const setCreatureText = (json, text) => withOwnText(json, json.name, { ...ownText(json), text })
// value undefined removes the field (an emptied number is "not set", not 0).
export function setCustomField(json, kind, field, value) {
  if (field === 'name') {
    const named = kind === 'monster' ? withOwnText(json, value, ownText(json)) : { ...json, name: value }
    return { ...named, [SECTION[kind]]: { ...json?.[SECTION[kind]], name: value } }
  }
  const out = setIn(json, CUSTOM_PATHS[kind][field], value)
  if (kind === 'affliction' && field === 'affliction_type') out['game-obj'] = value === 'curse' ? 'Curses' : 'Diseases'
  return out
}
// The slot kind a pasted block is, from its type, else game-obj, else its section;
// undefined when it says none of them (then any slot takes it).
const KIND_OF_TYPE = { creature: 'monster', hazard: 'hazard', affliction: 'affliction' }
const KIND_OF_GAME_OBJ = { Monsters: 'monster', Hazards: 'hazard', Diseases: 'affliction', Curses: 'affliction', Afflictions: 'affliction' }
const own = (map, key) => (Object.hasOwn(map, key) ? map[key] : undefined) // "type":"constructor" isn't a kind
function pastedKind(json) {
  return own(KIND_OF_TYPE, json.type) || own(KIND_OF_GAME_OBJ, json['game-obj']) || Object.keys(SECTION).find((k) => json[SECTION[k]] && typeof json[SECTION[k]] === 'object')
}
const NOUN = { monster: 'creature', hazard: 'hazard', affliction: 'affliction' }
// gql1.7 PR 3: a pasted pfsrd2 block (from the data API or pfsrd2-data) for a slot of
// `kind`. Checked for being one JSON object with a name and, when it says what it is,
// of the slot's kind (Design: a hazard in a creature slot made a card with only a name);
// anything else in it is kept as pasted. The API's {entry: …} wrapper is unwrapped.
// Returns { json } or { error } for the GM.
export function parsePastedBlock(text, kind) {
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return { error: "That isn't JSON. Paste a whole stat block." }
  }
  if (json?.entry && typeof json.entry === 'object' && !json.name) json = json.entry
  if (!json || typeof json !== 'object' || Array.isArray(json)) return { error: 'Paste one stat block (a JSON object).' }
  // A string: the name is rendered as text, and an object there would crash the page.
  if (typeof json.name !== 'string' || !json.name.trim()) return { error: 'That block has no name.' }
  const got = pastedKind(json)
  if (got && got !== kind) return { error: `That's ${got === 'affliction' ? 'an' : 'a'} ${NOUN[got]}. Paste it in ${got === 'affliction' ? 'an' : 'a'} ${NOUN[got]} slot.` }
  return { json }
}
// Design's nit: a block with neither name nor level shows "No details yet".
export function customBlockEmpty(json, kind) {
  return !String(customField(json, kind, 'name') ?? '').trim() && customField(json, kind, 'level') == null
}
// What the GM calls a left-out creature: its nickname, else its block's name.
export function leftOutName(line) {
  const name = (v) => String(v ?? '').trim()
  return name(line.monster.nickname) || name(customField(line.monster.ref.json, 'monster', 'name')) || 'an unnamed creature'
}
// lets-roll (#288, giow) takes a custom creature's name and max HP from its block and
// refuses the whole push without them, so the API's push leaves such a creature out
// (ContentRef.CustomIncomplete). These are the lines it leaves out, for naming to the GM.
export function customCreaturesLeftOut(enc) {
  return (activeEncounter(enc)?.content || []).filter((c) => {
    const ref = c.type === 'monster' && c.monster?.ref
    if (!isCustomRef(ref)) return false
    const hp = customField(ref.json, 'monster', 'hp')
    return !String(ref.json.name ?? '').trim() || !Number.isInteger(hp) || hp < 1 || hp > 2147483647
  })
}

// A monster/treasure line is persistable once it resolves to a game_id. A freshly-
// added row ({ ref: { game_id: '' } }) is still being filled and is dropped from
// the PUT body: it has nothing to save yet, and the API rejects an empty ref.
export function hasRef(line) {
  return Boolean(gameIdOf(line))
}

// A freeform/custom treasure item — one not in the pfsrd2 catalog (a gem, art
// object, trophy, quest item like AV's "peridot bead, 2 gp"). It rides in the
// ContentRef's opaque `json` field, which the API stores as-is and validates as
// non-empty content, so this needs no data/API change. Shape:
//   ref: { json: { name, value_cp } }   — value_cp null = unvalued (a worthless
//   trophy is 0); distinguished from a derived ref (which carries a base) and a
//   catalog ref (a game_id).
export function customTreasureRef(name = '', valueCp = null) {
  return { json: { name, value_cp: valueCp } }
}
// Custom-item value is stored in copper (matching the budget); the UI edits gp.
// An empty field is `null` (unvalued), NOT 0 — the two are distinct (a 0-gp trophy
// counts as 0; an unvalued item floors the total). Number('') === 0, so the empty
// case must be handled before coercing.
export const gpToCp = (str) => (str === '' ? null : Math.round(Number(str) * 100))
export const cpToGp = (cp) => (cp == null ? '' : cp / 100)
export function isCustomTreasure(line) {
  return isCustomRef(line?.ref)
}
// A treasure line references content (kept by the save filter) when it has a
// catalog game_id, a derived base, or a custom item with ACTUAL content — a name or
// a value. A freshly-added blank custom row (autosave caught mid-add, before the GM
// types anything) is dropped like an empty catalog row, so it doesn't persist and
// reload as a permanently-unvalued ghost line.
export function hasTreasureContent(line) {
  if (hasRef(line)) return true
  if (!isCustomTreasure(line)) return false
  const j = line.ref.json
  return Boolean(j?.name?.trim()) || j?.value_cp != null
}

// Build the PUT body (EncounterInput) from an encounter. Shared by the editor's
// autosave and the sidebar's "move to chapter" so both send the exact same shape
// — PUT replaces the resource, so every field must be echoed (a partial body
// would blank the omitted fields). Client-only _key/_name are stripped;
// half-filled rows without a ref are dropped. `status` is included only when
// present (release is a separate endpoint).
// Serialize a treasure line for the API: drop the client-only fields (_key, _compose, _packQty) and an empty
// value_tiers (all tiers null) — the API rejects value_tiers with no tier set, so an
// in-progress "variable value" toggle isn't sent until the GM enters a number.
export function treasureLineInput(line) {
  const { _key, _compose, _packQty, value_tiers, ...rest } = line
  const hasTier =
    value_tiers &&
    [value_tiers.crit_success, value_tiers.success, value_tiers.failure, value_tiers.crit_failure].some(
      (n) => typeof n === 'number',
    )
  // Its runes or spell aren't on yet (n5qd): save the row as unfilled, never as the plain base item.
  if (_compose) Object.assign(rest, { ref: { game_id: '' }, variant: '' })
  return hasTier ? { ...rest, value_tiers } : rest
}

// A gate only counts once it's complete (skill + dc >= 1) — the API rejects an
// empty {}, so an in-progress "gated" toggle isn't sent until the GM fills it in.
function poolGateInput(gate) {
  if (gate && gate.skill?.trim() && gate.dc >= 1) return { skill: gate.skill.trim(), dc: gate.dc }
  return undefined
}

// Pools to persist: those referenced by a kept treasure line, or carrying their
// own content (name / description / a complete gate). An empty, unused default pool
// is dropped so it doesn't linger as a ghost — the client re-materializes one when
// loot returns.
function treasurePoolsInput(enc) {
  const kept = (enc.treasure || []).filter(hasTreasureContent)
  const usedIds = new Set(kept.map((t) => t.pool_id).filter(Boolean))
  const out = []
  for (const p of enc.treasure_pools || []) {
    if (!p.id) continue
    const gate = poolGateInput(p.gate)
    if (usedIds.has(p.id) || p.name?.trim() || p.description?.trim() || gate) {
      out.push({ id: p.id, name: p.name || '', description: p.description || '', gate })
    }
  }
  return out
}

// The encounter's markdown body as titled blocks. text_blocks is authoritative; a
// legacy single `description` (pre-blocks) surfaces as ONE untitled block so it stays
// visible and migrates into text_blocks on the next save. Used by both the editor
// (display) and toEncounterInput (serialization) so the two never diverge.
export function encounterBlocks(enc) {
  if (enc?.text_blocks?.length) return enc.text_blocks
  if (enc?.description) return [{ title: '', body: enc.description }]
  return []
}

// A block list → its serialized form: trim titles, drop rows with neither title
// nor body. Shared by text_blocks and challenge_blocks so they never diverge.
function blocksInput(blocks) {
  return (blocks || [])
    .map((b) => ({ title: (b.title || '').trim(), body: b.body || '' }))
    .filter((b) => b.title || b.body)
}

// ── Unified Challenges list ────────────────────────────────────────────────────
// One ordered, drag-reorderable list interleaving monster / hazard / affliction /
// skill-check / markdown items. Supersedes the separate monsters/hazards/afflictions/
// skill_checks/challenge_blocks arrays: those are migrated in on load (keyed) and
// cleared on save, so `challenges` becomes authoritative — the description→text_blocks
// pattern. Each item is { id, type, monster? | skill_check? | markdown? } (monster
// carries monster/hazard/affliction, distinguished by type); id is the stable reorder key.
export const CHALLENGE_TYPES = ['monster', 'hazard', 'affliction', 'skill_check', 'markdown']
export const CHALLENGE_TYPE_LABELS = {
  monster: 'Monster',
  hazard: 'Hazard',
  affliction: 'Affliction',
  skill_check: 'Skill check',
  markdown: 'Text',
}

export function emptyChallenge(type) {
  const id = crypto.randomUUID()
  if (type === 'monster' || type === 'hazard' || type === 'affliction')
    return { id, type, monster: { ref: { game_id: '' }, count: 1, adjustment: 'none', nickname: '', loadout: [] } }
  if (type === 'skill_check') return { id, type, skill_check: { skill: '', dc: 0, description: '' } }
  return { id, type: 'markdown', markdown: { title: '', body: '' } }
}

// 65f2k: rows stored without an id get one from their room and place, so every reading of one
// version agrees: a save merges readings by row id, and with random ones it kept both sets. No
// ':' or '/', which the API splits ids on.
function withIds(e, rows, place = 'row') {
  const taken = new Set(rows.map((r) => r.id))
  return rows.map((r, i) => {
    let id = r.id || (e?.id ? `${e.id}-${place}-${i}` : crypto.randomUUID())
    while (!r.id && taken.has(id)) id += '-'
    return { ...r, id }
  })
}

// Build the unified list from a raw encounter: its `challenges` if present, else the
// legacy arrays in their old section order (monsters, hazards, afflictions, skill
// checks, then challenge markdown). Every item gets a stable id.
export function migrateChallenges(e) {
  if (e?.challenges?.length) return withIds(e, e.challenges, 'challenge')
  const out = []
  for (const m of e?.monsters || []) out.push({ type: 'monster', monster: m })
  for (const h of e?.hazards || []) out.push({ type: 'hazard', monster: h })
  for (const a of e?.afflictions || []) out.push({ type: 'affliction', monster: a })
  for (const s of e?.skill_checks || []) out.push({ type: 'skill_check', skill_check: s })
  for (const b of e?.challenge_blocks || []) out.push({ type: 'markdown', markdown: b })
  return withIds(e, out, 'challenge')
}

export function challengeItems(enc) {
  return enc?.challenges || []
}

// Move item `fromId` to sit where `toId` is (drag-reorder). Pure so the splice
// arithmetic is testable. Unknown ids or a no-op move return the list unchanged.
export function reorderById(list, fromId, toId) {
  if (fromId === toId) return list
  const from = (list || []).findIndex((c) => c.id === fromId)
  const to = (list || []).findIndex((c) => c.id === toId)
  if (from < 0 || to < 0) return list
  const arr = [...list]
  const [moved] = arr.splice(from, 1)
  arr.splice(to, 0, moved)
  return arr
}
// Typed views for the difficulty budget + entry prefetch. Prefer the unified list;
// fall back to a legacy array for an encounter not yet migrated (e.g. a raw rollup
// sibling that never passed through keyed()).
export function challengeMonsters(enc) {
  return enc?.challenges ? enc.challenges.filter((c) => c.type === 'monster').map((c) => c.monster || {}) : enc?.monsters || []
}
export function challengeHazards(enc) {
  return enc?.challenges ? enc.challenges.filter((c) => c.type === 'hazard').map((c) => c.monster || {}) : enc?.hazards || []
}
export function challengeAfflictions(enc) {
  return enc?.challenges ? enc.challenges.filter((c) => c.type === 'affliction').map((c) => c.monster || {}) : enc?.afflictions || []
}
export function challengeSkillChecks(enc) {
  return enc?.challenges ? enc.challenges.filter((c) => c.type === 'skill_check').map((c) => c.skill_check || {}) : enc?.skill_checks || []
}

// Serialize the unified list for a save: drop incomplete placeholders (a monster with
// no ref, a skill check without skill + DC≥1, an empty markdown), cleaning each payload
// through its existing serializer. Keeps id + type so reorder identity is stable.
export function challengesInput(enc) {
  const out = []
  for (const c of enc?.challenges || []) {
    if (c.type === 'monster' || c.type === 'hazard' || c.type === 'affliction') {
      if (!hasRef(c.monster || {})) continue
      out.push({ id: c.id, type: c.type, monster: monsterInput(c.monster) })
    } else if (c.type === 'skill_check') {
      const s = skillCheckInput(c.skill_check || {})
      if (!(s.skill && s.dc >= 1)) continue
      out.push({ id: c.id, type: c.type, skill_check: s })
    } else if (c.type === 'markdown') {
      const [md] = blocksInput([c.markdown || {}])
      if (!md) continue
      out.push({ id: c.id, type: c.type, markdown: md })
    }
  }
  return out
}

// ── Unified Encounter content list ─────────────────────────────────────────────
// The single ordered "Encounter" authoring list that merges Description + Challenges
// + Rewards. Supersedes text_blocks + challenges + treasure/treasure_pools/xp_awards/
// rewards/currency: all migrated into `content` on load (keyed) and cleared on save.
// Each item is { id, type, <payload> }. Pools are POSITIONAL headers — treasure/coin
// after a pool item (until the next pool) belong to it, so there is no per-line pool id.
export const CONTENT_SECTIONS = [
  { label: 'Text', types: ['markdown', 'box_text', 'image'] },
  { label: 'Challenges', types: ['monster', 'hazard', 'affliction', 'skill_check', 'object', 'subsystem', 'resolution'] }, // subsystem: gql1.6; object: 28se
  { label: 'Rewards', types: ['pool', 'treasure', 'coin', 'xp_award', 'reward'] },
  { label: 'Investigation', types: ['clue'] }, // gql1.10
  { label: 'Tables', types: ['table'] }, // gql1.5
]
export const CONTENT_TYPE_LABELS = {
  object: 'Object (AC, Hardness, HP)',
  clue: 'Clue',
  table: 'Rollable table',
  subsystem: 'Subsystem (chase, VP, influence…)',
  markdown: 'Text',
  box_text: 'Box text',
  image: 'Image',
  monster: 'Monster',
  hazard: 'Hazard',
  affliction: 'Affliction',
  skill_check: 'Skill check',
  pool: 'Treasure pool',
  treasure: 'Treasure',
  coin: 'Coin',
  xp_award: 'XP award',
  reward: 'Reward',
  resolution: 'Resolution',
}

// 28se: an object row's stats, in the book's order; blank is unset (6lh0).
export const OBJECT_STATS = [
  ['ac', 'AC', 'Armor Class'],
  ['hardness', 'Hardness', 'Hardness'],
  ['hp', 'HP', 'Hit Points'],
  ['bt', 'BT', 'Broken Threshold'],
]
// The book's stat line: "AC 10; Hardness 2, HP 3 (BT 1)". Unset stats drop out.
// 6lh0: a stat is set when it's a number >= 0 (0 is printed, e.g. a fragile object's
// Hardness 0); blank, null or missing is unset.
export const objectStatSet = (v) => v !== '' && v != null && Number.isFinite(Number(v)) && Number(v) >= 0
export function objectStatLine(o = {}) {
  const set = (k) => objectStatSet(o[k])
  const ac = set('ac') ? `AC ${o.ac}` : ''
  const bt = set('bt') ? `(BT ${o.bt})` : '' // 642g: bracketed, as the book prints it
  const hp = set('hp') ? [`HP ${o.hp}`, bt].filter(Boolean).join(' ') : ''
  const durab = [set('hardness') ? `Hardness ${o.hardness}` : '', hp].filter(Boolean).join(', ')
  return [ac, [durab, hp ? '' : bt].filter(Boolean).join(' ')].filter(Boolean).join('; ')
}

export function emptyContentItem(type) {
  const id = crypto.randomUUID()
  switch (type) {
    case 'monster':
    case 'hazard':
    case 'affliction':
      return { id, type, monster: { ref: { game_id: '' }, count: 1, adjustment: 'none', nickname: '', loadout: [] } }
    case 'skill_check':
      return { id, type, skill_check: { skill: 'Perception', dc: 0, description: '' } } // Perception is the common default
    case 'box_text':
    case 'markdown':
      return { id, type, markdown: { title: '', body: '' } }
    case 'pool':
      return { id, type, pool: { name: '', gate: null } }
    case 'treasure':
      return { id, type, treasure: emptyTreasure() }
    case 'coin':
      return { id, type, coin: {} }
    case 'xp_award':
      return { id, type, xp_award: { amount: 0, reason: '' } }
    case 'reward':
      return { id, type, reward: { kind: 'information', label: '', description: '' } }
    case 'image':
      return { id, type, image: { key: '', caption: '', alt: '' } }
    case 'resolution': // n4ol: an alternative outcome
      return { id, type, resolution: { name: '', note: '', replaces_combat_xp: false } }
    case 'clue': // gql1.10
      return { id, type, clue: { name: '', text: '' } }
    case 'object': // 28se
      return { id, type, object: { name: '', text: '' } }
    case 'table': // gql1.5
      return { id, type, table: { name: '', die: 'd6', rows: [withKey({ min: 1, max: 1, text: '' })] } }
    case 'subsystem': // gql1.6
      return { id, type, subsystem: { name: '', kind: '', obstacles: [], thresholds: [] } }
    default:
      return { id, type }
  }
}

// A legacy text block that reads as read-aloud text, as box text, else null. Legacy
// blocks carry no read-aloud flag, so this goes by the module conventions: a title
// naming it ("Read-aloud", "Boxed text"), or a body that is all blockquote (its `>`
// markers are dropped, since the box already sets it apart).
// ponytail: title/blockquote heuristic; a block written any other way stays markdown.
export function readAloudBlock(b) {
  if (/\bread[- ]?aloud\b|\bbox(ed)? text\b/i.test(b.title || '')) return b
  const lines = (b.body || '').split('\n').filter((l) => l.trim())
  if (!lines.length || !lines.every((l) => /^ {0,3}>/.test(l))) return null
  return { ...b, body: (b.body || '').replace(/^ {0,3}> ?/gm, '') }
}

// Build the ordered content list from a raw encounter: its `content` if present, else
// migrate every legacy source in reading order — Description (text_blocks) → Challenges
// (challenges, or the raw monster/hazard/affliction/skill/challenge_blocks arrays) →
// Rewards. Rewards migrate to positional pools: a named/gated pool becomes a `pool`
// header followed by its treasure; the unnamed default pool's loot stays headerless;
// then coins → one coin item, xp_awards, and non-treasure rewards.
export function migrateContent(e) {
  if (e?.content?.length) return withIds(e, e.content)
  const out = []
  const add = (type, payload, key) => out.push({ type, [key]: payload })
  // Description (read-aloud blocks become box text; see readAloudBlock)
  for (const b of encounterBlocks(e)) {
    const box = readAloudBlock(b)
    if (box) add('box_text', box, 'markdown')
    else add('markdown', b, 'markdown')
  }
  // Challenges (challenges list if present, else the raw arrays via migrateChallenges)
  const challenges = migrateChallenges(e)
  for (const c of challenges) {
    const item = { id: c.id, type: c.type }
    if (c.monster) item.monster = c.monster
    if (c.skill_check) item.skill_check = c.skill_check
    if (c.markdown) item.markdown = c.markdown
    out.push(item)
  }
  // Rewards → positional pools
  const pools = e?.treasure_pools || []
  const treasure = e?.treasure || []
  const poolIds = new Set(pools.map((p) => p.id))
  for (const t of treasure) if (!t.pool_id || !poolIds.has(t.pool_id)) add('treasure', t, 'treasure') // default (headerless) group first
  for (const p of pools) {
    if (p.name || p.gate) add('pool', { name: p.name || '', gate: p.gate || null }, 'pool') // bare default pool → no header
    // A pool's GM prose (the old TreasurePool.description) is preserved as a markdown
    // item under its header rather than dropped.
    if (p.description) add('markdown', { title: '', body: p.description }, 'markdown')
    for (const t of treasure) if (t.pool_id === p.id) add('treasure', t, 'treasure')
  }
  const cur = e?.currency || {}
  if (cur.cp || cur.sp || cur.gp || cur.pp) add('coin', cur, 'coin')
  for (const a of e?.xp_awards || []) add('xp_award', a, 'xp_award')
  for (const r of e?.rewards || []) add('reward', r, 'reward')
  return withIds(e, out)
}

export function contentItems(enc) {
  return enc?.content || []
}

// Typed views for the difficulty/treasure budget + entry prefetch. Prefer `content`;
// fall back through the challenge selectors (which fall back to the legacy arrays) so a
// not-yet-migrated rollup sibling still computes.
export function contentMonsters(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'monster').map((c) => c.monster || {}) : challengeMonsters(enc)
}
export function contentHazards(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'hazard').map((c) => c.monster || {}) : challengeHazards(enc)
}
export function contentAfflictions(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'affliction').map((c) => c.monster || {}) : challengeAfflictions(enc)
}
export function contentSkillChecks(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'skill_check').map((c) => c.skill_check || {}) : challengeSkillChecks(enc)
}
export function contentTreasure(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'treasure').map((c) => c.treasure || {}) : enc?.treasure || []
}
// All coin items summed into one Currency for the treasure-value budget.
export function contentCurrency(enc) {
  if (!enc?.content) return enc?.currency || {}
  const sum = { cp: 0, sp: 0, gp: 0, pp: 0 }
  for (const c of enc.content) if (c.type === 'coin' && c.coin) for (const k of ['cp', 'sp', 'gp', 'pp']) sum[k] += Number(c.coin[k]) || 0
  return sum
}
export function contentXPAwards(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'xp_award').map((c) => c.xp_award || {}) : enc?.xp_awards || []
}
export function contentRewards(enc) {
  return enc?.content ? enc.content.filter((c) => c.type === 'reward').map((c) => c.reward || {}) : enc?.rewards || []
}

// Serialize the unified "Encounter" list for a save. EVERY item the GM added
// persists — including incomplete ones (a monster with no ref, a check without a
// DC, a nameless pool, a labelless reward) — so in-progress work is never lost on a
// navigate-away. Payloads are only CLEANED (trimmed, numbers coerced) here; the
// API's save-time validation is structural too. Completeness is a draft→done gate,
// not a save gate. Keeps id + type so reorder identity is stable.
export function contentInput(enc) {
  const out = []
  for (const c of enc?.content || []) {
    const before = out.length
    switch (c.type) {
      case 'monster':
      case 'hazard':
      case 'affliction':
        out.push({ id: c.id, type: c.type, monster: monsterInput(c.monster || {}) })
        break
      case 'skill_check':
        out.push({ id: c.id, type: c.type, skill_check: skillCheckInput(c.skill_check || {}) })
        break
      case 'markdown':
      case 'box_text':
        out.push({ id: c.id, type: c.type, markdown: markdownBlockInput(c.markdown) })
        break
      case 'pool':
        out.push({
          id: c.id,
          type: c.type,
          pool: { name: (c.pool?.name || '').trim(), gate: gateInput(c.pool?.gate), ...(c.pool?.not_found ? { not_found: true } : {}) },
        })
        break
      case 'treasure':
        out.push({ id: c.id, type: c.type, treasure: treasureLineInput(c.treasure || {}) })
        break
      case 'coin':
        out.push({ id: c.id, type: c.type, coin: coinInput(c.coin) })
        break
      case 'xp_award':
        out.push({ id: c.id, type: c.type, xp_award: awardInput(c.xp_award || {}) })
        break
      case 'reward':
        out.push({ id: c.id, type: c.type, reward: rewardInput(c.reward || {}) })
        break
      case 'image': // ugom.2; url is read-only (the API derives it from the key)
        out.push({ id: c.id, type: c.type, image: { key: c.image?.key || '', caption: (c.image?.caption || '').trim(), alt: (c.image?.alt || '').trim() } })
        break
      case 'resolution': {
        const r = c.resolution || {}
        out.push({ id: c.id, type: c.type, resolution: { name: (r.name || '').trim(), note: (r.note || '').trim(), ...(r.replaces_combat_xp ? { replaces_combat_xp: true } : {}) } })
        break
      }
      case 'object': {
        const o = c.object || {}
        const stats = Object.fromEntries(OBJECT_STATS.filter(([k]) => objectStatSet(o[k])).map(([k]) => [k, Math.round(Number(o[k]))]))
        out.push({ id: c.id, type: c.type, object: { name: (o.name || '').trim(), ...stats, ...(o.text?.trim() ? { text: o.text.trim() } : {}) } })
        break
      }
      case 'clue': {
        const k = c.clue || {}
        const check = k.check?.skill ? { skill: k.check.skill.trim(), dc: k.check.dc || 0 } : null
        out.push({ id: c.id, type: c.type, clue: { name: (k.name || '').trim(), ...(k.text?.trim() ? { text: k.text.trim() } : {}), ...(check ? { check } : {}), ...(k.after?.length ? { after: k.after } : {}) } })
        break
      }
      case 'table': {
        const t = c.table || {}
        const rows = (t.rows || []).map((r) => ({
          min: Math.round(Number(r.min) || 0),
          max: Math.round(Number(r.max) || 0),
          ...(r.text?.trim() ? { text: r.text.trim() } : {}),
          ...(r.monster ? { monster: monsterInput(r.monster) } : r.treasure ? { treasure: treasureLineInput(r.treasure) } : {}),
        }))
        out.push({ id: c.id, type: c.type, table: { name: (t.name || '').trim(), die: (t.die || '').trim(), rows } })
        break
      }
      case 'subsystem': {
        const s = c.subsystem || {}
        const int = (v) => Math.round(Number(v) || 0)
        const trim = (k, v) => (v?.trim() ? { [k]: v.trim() } : {})
        const degrees = Object.fromEntries(Object.entries(s.degrees || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, int(v)]))
        out.push({
          id: c.id,
          type: c.type,
          subsystem: {
            name: (s.name || '').trim(),
            ...trim('kind', s.kind),
            ...trim('text', s.text),
            ...(Object.keys(degrees).length ? { degrees } : {}),
            obstacles: (s.obstacles || []).map((o) => ({
              name: (o.name || '').trim(),
              ...trim('text', o.text),
              ...(o.points !== '' && o.points != null ? { points: int(o.points) } : {}),
              // a check with a skill or a DC is the GM's; only a blank one drops
              checks: (o.checks || []).filter((k) => k.skill?.trim() || (k.dc !== '' && k.dc != null)).map((k) => ({ skill: (k.skill || '').trim(), dc: int(k.dc) })),
            })),
            thresholds: (s.thresholds || []).filter((t) => (t.points !== '' && t.points != null) || t.text?.trim()).map((t) => ({ points: int(t.points), ...trim('text', t.text) })),
          },
        })
        break
      }
      default:
        break
    }
    if (c.source && out.length > before) out[before].source = c.source // gql1.1
    // gql1.4: gear follows its creature, so only a non-gear row carries its own tag.
    if (c.only_in?.length && out.length > before && !c.treasure?.from_creature) out[before].only_in = c.only_in
    if (c.if_resolved?.length && out.length > before && REWARD_TYPES.has(c.type)) out[before].if_resolved = c.if_resolved // n4ol
  }
  return out
}

// A single markdown / box-text block, cleaned. Kept even when empty so a just-added
// text block survives a navigate-away before the GM types anything.
function markdownBlockInput(b) {
  return { title: (b?.title || '').trim(), body: b?.body || '' }
}

// A coin drop: keep only the positive denominations. Always returns an object (never
// null) — the item itself persists even when zeroed; the API accepts amounts >= 0.
function coinInput(coin) {
  const out = {}
  for (const k of ['cp', 'sp', 'gp', 'pp']) {
    const n = Math.round(Number(coin?.[k]) || 0)
    if (n > 0) out[k] = n
  }
  // we5k.2.5: an excluded drop keeps its reason + note.
  if (coin?.state && coin.state !== 'intact') {
    out.state = coin.state
    if (coin.state_note) out.state_note = coin.state_note
  }
  return out
}

// A pool's discovery gate. Kept when the GM entered EITHER a skill or a DC (partial
// work is preserved); null only when the gate is entirely blank (ungated).
function gateInput(gate) {
  if (!gate) return null
  const skill = (gate.skill || '').trim()
  const dc = Math.round(Number(gate.dc) || 0)
  return skill || dc ? { skill, dc } : null
}

// When markdown block `removed` is deleted, every higher block shifts down one, so the
// set of edit-mode block indices must remap: indices below `removed` stay, the removed
// one drops, and indices above decrement. Pure so the off-by-one is testable.
export function reindexEditingAfterRemove(editing, removed) {
  const next = new Set()
  for (const k of editing) {
    if (k < removed) next.add(k)
    else if (k > removed) next.add(k - 1)
  }
  return next
}

export function toEncounterInput(enc) {
  const input = {
    name: enc.name,
    chapter_id: enc.chapter_id || '',
    description: '',
    notes: enc.notes || '',
    closeout_notes: enc.closeout_notes || '',
    // The single ordered "Encounter" content list. Supersedes text_blocks / challenges /
    // treasure / treasure_pools / xp_awards / rewards / currency — all omitted here so the
    // full-replace PUT clears them (the description→text_blocks migration pattern).
    content: contentInput(enc),
    source: enc.source || null, // gql1.1; null clears
    room_type: enc.room_type || 'combat',
    // Keep every exit row, INCLUDING blank ones — a "+ exit" placeholder must persist
    // so it survives a navigate-away before the GM fills in the target/label (the map
    // ignores empty exits; the API accepts them). Don't filter here.
    exits: (enc.exits || []).map(exitInput),
    // d886: blank rows persist like exits. Always sent (the API keeps them when omitted).
    preconditions: (enc.preconditions || []).map(preconditionInput),
    repeats: (enc.repeats || '').trim(),
    printed_threat: enc.printed_threat || '', // gql1.3
    // gql1.4: variants and bundles are authored; variant is the run's pick (play state).
    variants: (enc.variants || []).map(({ id, name, kind, default: d }) => ({ id, name: (name || '').trim(), kind, ...(d ? { default: true } : {}) })),
    treasure_bundles: Math.max(0, Math.round(Number(enc.treasure_bundles) || 0)),
    variant: enc.variant || '',
    resolutions: enc.resolutions || [], // n4ol: the run's ticks (play state)
    found: enc.found || [], // gql1.10: the run's found clues (play state)
    rolled: enc.rolled || {}, // gql1.5: the run's rolls per table (play state)
    points: enc.points || {}, // gql1.6: the run's tally per subsystem (play state)
  }
  // Party overrides use the shared clear-encoding: set when overridden, omitted
  // when nil so the full-replace PUT clears back to inherit (encounter -> chapter
  // -> campaign).
  Object.assign(input, partyFields(enc))
  // muz0.7 room view: the API keeps these when omitted, so always send the current
  // value (null clears). map_image goes in its write shape only: the strict decoder
  // rejects the GET-only url.
  input.map_region = enc.map_region ? { x: enc.map_region.x, y: enc.map_region.y, w: enc.map_region.w, h: enc.map_region.h } : null
  input.map_image = enc.map_image ? { key: enc.map_image.key, width: enc.map_image.width, height: enc.map_image.height } : null
  if (enc.status) input.status = enc.status
  return input
}

// The exact PUT body for a save: toEncounterInput plus the rule that a released
// encounter's body must not carry status — release is its own endpoint, so a
// regular save/move must never move status. (Today's callers only save drafts,
// so the strip is defensive; the invariant is asserted in the tests.)
export function buildInput(enc) {
  const input = toEncounterInput(enc)
  if (enc.status === 'released') delete input.status
  return input
}

export function emptyMonster() {
  return withKey({ ref: { game_id: '' }, count: 1, adjustment: 'none', nickname: '', loadout: [] })
}

// One piece of a monster's equipment loadout (0o77): a catalog or composed (runed)
// item ref + qty (+ variant). Same ref shape as treasure — ItemComposeView authors
// it, budget.js prices it, and "send to treasure" copies it into the loot.
export function emptyLoadoutItem() {
  return withKey({ ref: { game_id: '' }, qty: 1, variant: '' })
}

// Serialize a loadout item for the API: drop _key, keep ref opaque, floor qty at 1,
// include variant only when set.
export function loadoutItemInput(item) {
  const { _key, ...rest } = item
  return {
    ref: rest.ref,
    qty: Math.max(1, Math.round(Number(rest.qty) || 1)),
    ...(rest.variant ? { variant: rest.variant } : {}),
  }
}

// Serialize a monster line: drop _key and clean its loadout (drop ref-less rows +
// their _keys). Loadout is omitted when empty so the wire stays minimal.
export function monsterInput(m) {
  const { _key, loadout, ...rest } = m
  const lo = (loadout || []).filter((x) => hasRef(x) && !x._compose).map(loadoutItemInput)
  return lo.length ? { ...rest, loadout: lo } : rest
}

// A hazard row: ref + count (a haunt/hazard has no elite/weak, so no adjustment).
export function emptyHazard() {
  return withKey({ ref: { game_id: '' }, count: 1, nickname: '' })
}

// An affliction row (curse/disease): ref + count. No elite/weak (no adjustment) and no
// nickname — AfflictionLine derives its label purely from the entry name, so a nickname
// field would be dead weight that only round-trips an empty string to the API.
export function emptyAffliction() {
  return withKey({ ref: { game_id: '' }, count: 1 })
}

// A non-combat XP award line (story/exploration/quest milestone, ally recruited).
// amount is XP; reason is the GM's label. _key is the client-only React key.
export function emptyAward() {
  return withKey({ amount: 0, reason: '' })
}

// Serialize an XP award for the API: drop the client _key, coerce amount to a
// whole number, trim the reason. Zero-amount lines still persist (in-progress work).
// amount is rounded to an integer because the API's Go `int` rejects a fractional
// JSON number outright — which would fail the whole PUT and surface only as an opaque
// "Save failed" (XP is always whole anyway).
export function awardInput(a) {
  const { _key, ...rest } = a
  return { amount: Math.round(Number(rest.amount) || 0), reason: (rest.reason || '').trim() }
}

// A non-treasure reward slot (information/ritual/ally/item). kind + a short label,
// with optional GM markdown. _key is the client-only React key.
export function emptyReward() {
  return withKey({ kind: 'information', label: '', description: '' })
}

// Serialize a reward for the API: drop the client _key, trim the label. A labelless
// row still persists (in-progress work); the API requires no label at save time.
export function rewardInput(r) {
  const { _key, ...rest } = r
  return { kind: rest.kind, label: (rest.label || '').trim(), description: rest.description || '' }
}

// A structured skill-check / discovery entry (e.g. "DC 12 Perception to spot the
// loose planks"). skill + dc + a markdown effect. _key is the client-only React key.
export function emptySkillCheck() {
  return withKey({ skill: '', dc: 0, description: '' })
}

export const SKILL_CHECK_DEGREES = ['crit_success', 'success', 'failure', 'crit_failure']
export const SKILL_CHECK_DEGREE_LABELS = {
  crit_success: 'Critical Success',
  success: 'Success',
  failure: 'Failure',
  crit_failure: 'Critical Failure',
}

// Serialize a skill check for the API: drop the client _key, trim the skill, coerce
// dc to a whole number. Incomplete rows (no skill, no dc) still persist — the API
// requires neither at save time. dc is rounded because the API's Go `int` rejects a
// fractional JSON number outright — which would fail the whole PUT as an opaque
// "Save failed" (DCs are always whole anyway).
export function skillCheckInput(s) {
  const { _key, ...rest } = s
  const out = { skill: (rest.skill || '').trim(), dc: Math.round(Number(rest.dc) || 0), description: rest.description || '' }
  // xhwl: richer structure, all optional. Successes only when >1 (1 is the default);
  // alternatives dropped if incomplete (API requires skill + dc>=1); outcomes keep
  // only the non-empty degrees.
  const successes = Math.round(Number(rest.successes) || 0)
  if (successes > 1) out.successes = successes
  const alternatives = (rest.alternatives || [])
    .map((a) => ({ skill: (a.skill || '').trim(), dc: Math.round(Number(a.dc) || 0) }))
    .filter((a) => a.skill || a.dc) // keep partial rows (in-progress work); drop only fully-blank ones
  if (alternatives.length) out.alternatives = alternatives
  const outcomes = {}
  for (const k of SKILL_CHECK_DEGREES) if ((rest.outcomes?.[k] || '').trim()) outcomes[k] = rest.outcomes[k]
  if (Object.keys(outcomes).length) out.outcomes = outcomes
  return out
}

// The one-line label for a skill check — "Perception DC 18", "Thievery DC 25 ×4",
// "Thievery DC 22 or Religion DC 20". Shared by the read-only editor + print sheet.
export function skillCheckLabel(s) {
  let base = `${s.skill || 'Skill'}${s.dc ? ` DC ${s.dc}` : ''}`
  if (Number(s.successes) > 1) base += ` ×${s.successes}`
  for (const a of s.alternatives || []) if (a.skill && a.dc) base += ` or ${a.skill} DC ${a.dc}`
  return base
}

// An exit / connectivity edge: a passage to another encounter (to_encounter_id, a
// soft reference) or an external destination named by label ("Exterior"). `secret`
// marks a secret door (per-direction), and skill/dc are an optional check to find or
// traverse it. _key is the client-only React key.
export function emptyExit() {
  return withKey({ to_encounter_id: '', label: '', secret: false, skill: '', dc: 0, kind: '' })
}

// vwum: how a passage works. '' is an ordinary open way; the rest match the API's
// Exit.kind enum. Independent of `secret` (a hidden locked door is both).
export const EXIT_KINDS = [
  ['', 'Open way'],
  ['locked', 'Locked'],
  ['stuck', 'Stuck'],
  ['one_way', 'One-way'],
  ['stairs', 'Stairs'],
  ['teleport', 'Teleport'],
]
// The kind as a caption word ("locked", "one-way"); '' for an open way.
export const exitKindWord = (kind) => (kind ? (EXIT_KINDS.find(([k]) => k === kind)?.[1] || '').toLowerCase() : '')

// Incoming connectivity for the exits editor: sibling encounters whose exits point AT
// `encounterId`. One entry per source (deduped), each with its `label` and a
// `connected` flag — true when this room already links back (the passage is two-way).
// Pure/testable; the editor renders these + a "connect" that adds the reciprocal exit.
export function incomingLinks(encounterId, siblingEncounters, currentExits) {
  const id = String(encounterId)
  const backLinks = new Set((currentExits || []).map((e) => String(e.to_encounter_id)).filter(Boolean))
  const out = []
  const seen = new Set()
  for (const s of siblingEncounters || []) {
    const sid = String(s.id)
    if (sid === id || seen.has(sid)) continue
    const hit = (s.exits || []).find((x) => String(x.to_encounter_id) === id)
    if (!hit) continue
    seen.add(sid)
    out.push({ id: sid, name: s.name || 'Untitled', label: hit.label || '', connected: backLinks.has(sid) })
  }
  return out
}

// muz0.8: the rooms this one connects to either way, for the Room tab's navigation.
// Its own linked exits come first (exit order), then rooms whose exits lead here that
// it doesn't link back to. Targets not among the siblings (deleted) are skipped.
export function roomNeighbours(encounterId, exits, siblings) {
  const byId = new Map((siblings || []).map((s) => [String(s.id), s]))
  const seen = new Set([String(encounterId)])
  const out = []
  for (const x of exits || []) {
    const id = String(x.to_encounter_id || '')
    const s = byId.get(id)
    if (!s || seen.has(id)) continue
    seen.add(id)
    out.push({ id, name: s.name || 'Untitled', label: x.label || '' })
  }
  for (const inc of incomingLinks(encounterId, siblings, exits)) {
    if (seen.has(inc.id)) continue
    seen.add(inc.id)
    out.push({ id: inc.id, name: inc.name, label: 'leads here' }) // 8ntbh: its own label describes the way in, not the way back
  }
  return out
}

// Serialize an exit for the API: drop the client _key, trim the label/skill, round DC.
export function exitInput(e) {
  const { _key, ...rest } = e
  return {
    to_encounter_id: rest.to_encounter_id || '',
    label: (rest.label || '').trim(),
    secret: !!rest.secret,
    skill: (rest.skill || '').trim(),
    dc: Math.round(Number(rest.dc) || 0),
    // Only when set: an open way sends today's payload unchanged.
    ...(rest.kind ? { kind: rest.kind } : {}),
  }
}

// d886: a precondition says this encounter happens only after another one
// (after_encounter_id, a soft reference like an exit's) with an optional note for
// what the module says ("after A11 is destroyed; DC drops to 20"). Authoring only.
export function emptyPrecondition() {
  return withKey({ after_encounter_id: '', note: '' })
}

export function preconditionInput(p) {
  return { after_encounter_id: p.after_encounter_id || '', note: (p.note || '').trim() }
}

// The "Gated: after X" badge: each linked precondition whose encounter is among the
// siblings, once each, in row order. Unlinked rows and deleted targets are skipped.
export function gatedBy(preconditions, siblings) {
  const byId = new Map((siblings || []).map((s) => [String(s.id), s]))
  const seen = new Set()
  const out = []
  for (const p of preconditions || []) {
    const id = String(p.after_encounter_id || '')
    const s = byId.get(id)
    if (!s || seen.has(id)) continue
    seen.add(id)
    out.push({ id, name: s.name || 'Untitled', note: (p.note || '').trim() })
  }
  return out
}

export function emptyTreasure() {
  return withKey({
    ref: { game_id: '' },
    qty: 1,
    variant: '', // chosen version by name (e.g. "Striking (Greater)"); '' = none picked yet
    masked: false,
    mask_label: '',
    identify_dc: 0,
    sale_class: 'normal',
    state: 'intact',
  })
}

// clearSaveErrorOnSave decides whether an app-level save-error banner should clear
// when a record saves. It clears ONLY when the record that just saved is the SAME
// one that failed (matched by id) — a DIFFERENT record saving must not wipe record
// X's still-unsaved warning (views are mutually exclusive, so X isn't on screen to
// re-fail). ids may be number (list) or string (URL restore), so compare as strings.
// Returns the next saveError value: null to clear, or the unchanged {what,id}. (3kni)
export function clearSaveErrorOnSave(saveError, saved) {
  if (!saveError || !saved || saved.id == null || saveError.id == null) return saveError
  return String(saveError.id) === String(saved.id) ? null : saveError
}

// gql1.4 encounter variants (encounter-lifecycle-bridge.md "Encounter variants"),
// mirroring the API's model.Active: one content list, filtered by the active variant.
export const VARIANT_KINDS = { subtier: 'Subtier', party: 'Party size', condition: 'Condition' }

// The variant being played: the pick if it still exists, else the default; '' = none.
export function activeVariant(enc) {
  const vs = enc?.variants || []
  return (vs.find((v) => v.id === enc.variant) || vs.find((v) => v.default) || { id: '' }).id
}

// inVariant reports whether content row c plays in variant v. Gear follows its
// carrier (from_creature "<item id>:<n>"); a dangling carrier keeps the gear.
export function inVariant(content, c, v) {
  if (!v) return true
  const tagged = (x) => !x.only_in?.length || x.only_in.includes(v)
  const from = c.treasure?.from_creature
  if (from) {
    const owner = content.find((x) => x.id === from.slice(0, from.lastIndexOf(':')))
    return !owner || tagged(owner)
  }
  return tagged(c)
}

// The encounter as its active variant plays it: that variant's rows, and kills
// only for their creatures, so an old variant's kill never releases gear. For
// reading (budget, package); never save it.
export function activeEncounter(enc) {
  if (!enc) return enc
  // n4ol: then rewards not earned under the ticked resolutions drop out (pending).
  return { ...variantEncounter(enc), content: variantEncounter(enc).content?.filter((c) => !pendingReward(enc, c)) }
}

function variantEncounter(enc) {
  const v = activeVariant(enc)
  if (!v) return enc
  const content = (enc.content || []).filter((c) => inVariant(enc.content, c, v))
  const keep = new Set(content.filter((c) => c.monster).map((c) => c.id))
  const kills = Object.fromEntries(Object.entries(enc.kills || {}).filter(([k]) => keep.has(k.slice(0, k.lastIndexOf(':')))))
  return { ...enc, content, kills }
}

// newVariant is a fresh variant row; the first one an encounter gets is its default.
export function newVariant(existing = []) {
  return { id: crypto.randomUUID(), name: '', kind: 'subtier', ...(existing.length ? {} : { default: true }) }
}

// removeVariant returns the patch that drops variant id: its tag comes off every
// row (a row left untagged plays in all variants), a pick of it is cleared, and
// the default passes to the first remaining variant.
export function removeVariant(enc, id) {
  let variants = (enc.variants || []).filter((v) => v.id !== id)
  if (variants.length && !variants.some((v) => v.default)) variants = variants.map((v, i) => (i ? v : { ...v, default: true }))
  const content = (enc.content || []).map((c) => (c.only_in?.includes(id) ? { ...c, only_in: c.only_in.filter((x) => x !== id) } : c))
  return { variants, content, ...(enc.variant === id ? { variant: '' } : {}) }
}

// n4ol alternative resolutions (encounter-lifecycle-bridge.md "Alternative
// resolutions"): `resolution` rows are outcomes; a reward row's if_resolved names
// the outcomes it's earned under; a run ticks any (resolutions), none = fought.
export const REWARD_TYPES = new Set(['treasure', 'coin', 'xp_award', 'reward'])

// FOUGHT is the built-in outcome for the fight (no row; 521-architect #48). No ticks
// counts as [fought], so a fought-tagged reward is earned by default.
export const FOUGHT = 'fought'
export function ticks(enc) {
  return enc?.resolutions?.length ? enc.resolutions : [FOUGHT]
}

// pendingReward: a tagged reward none of whose resolutions is ticked. Shown, not
// counted, never released.
export function pendingReward(enc, c) {
  return Boolean(c.if_resolved?.length) && !c.if_resolved.some((id) => ticks(enc).includes(id))
}

// outcomeOptions: Fought plus the resolution rows, or none while the encounter has
// no rows (opt-in: nothing shows until the author adds one).
export function outcomeOptions(enc) {
  const rows = resolutionRows(enc)
  if (!rows.length) return []
  return [{ id: FOUGHT, name: 'Fought' }, ...rows.map((c) => ({ id: c.id, name: c.resolution?.name || 'Unnamed resolution', note: c.resolution?.note, replaces: !!c.resolution?.replaces_combat_xp }))]
}

// tickOutcome: the GM ticks or unticks an outcome. Ticking one that replaces the combat
// XP unticks Fought, and ticking Fought unticks those; any other mix is free.
export function tickOutcome(enc, id, on) {
  const replacing = new Set(resolutionRows(enc).filter((c) => c.resolution?.replaces_combat_xp).map((c) => c.id))
  let next = on ? [...ticks(enc).filter((x) => x !== id), id] : ticks(enc).filter((x) => x !== id)
  if (on && replacing.has(id)) next = next.filter((x) => x !== FOUGHT)
  if (on && id === FOUGHT) next = next.filter((x) => !replacing.has(x))
  return next
}

// The encounter's resolution rows in its active variant.
export function resolutionRows(enc) {
  return (variantEncounter(enc || {}).content || []).filter((c) => c.type === 'resolution')
}

// combatXpReplaced: a ticked resolution says its story award stands instead of
// the combat XP.
export function combatXpReplaced(enc) {
  return resolutionRows(enc).some((c) => c.resolution?.replaces_combat_xp && (enc.resolutions || []).includes(c.id))
}

// withoutResolution is the patch that removes resolution row id: its tag comes off
// every reward and a tick of it is cleared.
export function withoutResolution(enc, content, id) {
  return {
    content: content.filter((c) => c.id !== id).map((c) => (c.if_resolved?.includes(id) ? { ...c, if_resolved: c.if_resolved.filter((x) => x !== id) } : c)),
    ...((enc.resolutions || []).includes(id) ? { resolutions: enc.resolutions.filter((x) => x !== id) } : {}),
  }
}

export const rowFor = (rows, n) => (rows || []).findIndex((r) => n >= r.min && n <= r.max)

// A rolled row's treasure as its roll plays it: only the roll holds play state.
export const rolledTreasure = (treasure, roll) => ({ ...treasure, state: undefined, state_note: undefined, qty_moving: undefined, value_degree: undefined, ...roll.outcomes?.loot })

// The API's ContentRef.isEmpty: it releases gear with any other ref.
const blankRef = (r) => !r || !(r.entry_id || r.game_id || r.json || r.modifications?.length || !blankRef(r.base))

// withRolls mirrors the API's Encounter.WithRolls: a table's rolled creatures and loot
// follow its row, and those creatures' gear goes before the first pool. For reading
// (the close-out package); never save it.
export function withRolls(enc) {
  if (!Object.keys(enc?.rolled || {}).length) return enc
  const taken = new Set((enc.content || []).map((c) => c.id))
  const gear = []
  const content = (enc.content || []).flatMap((c) => {
    if (c.type !== 'table') return [c]
    const rolled = (enc.rolled[c.id] || []).flatMap((r) => {
      const id = `${c.id}/${r.id}`
      const row = c.table?.rows?.[rowFor(c.table.rows, r.value)]
      if (!row || taken.has(id)) return []
      const item = { id, only_in: c.only_in, if_resolved: c.if_resolved }
      if (row.treasure) return [{ ...item, type: 'treasure', treasure: rolledTreasure(row.treasure, r) }]
      if (!row.monster) return []
      for (let n = 1; n <= Math.max(1, Number(row.monster.count) || 1); n++) {
        ;(row.monster.loadout || []).forEach((li, j) => {
          const key = `gear${n}.${j}`
          if (blankRef(li.ref) || !(li.qty >= 1) || taken.has(`${id}/${key}`)) return
          gear.push({ id: `${id}/${key}`, type: 'treasure', if_resolved: c.if_resolved, treasure: { ref: li.ref, qty: li.qty, variant: li.variant, from_creature: `${id}:${n}`, ...r.outcomes?.[key] } })
        })
      }
      return [{ ...item, type: 'monster', monster: row.monster }]
    })
    return [c, ...rolled]
  })
  const at = content.findIndex((c) => c.type === 'pool')
  content.splice(at < 0 ? content.length : at, 0, ...gear)
  return { ...enc, content }
}

// What a released line kept back, by line id: "2 of 3 released; 1 destroyed: one burst".
// A line that went whole has none.
export function releasedNotes(enc) {
  const { content = [], kills } = activeEncounter(withRolls(enc))
  const notes = {}
  let unfound = false
  for (const c of content) {
    if (c.type === 'pool') unfound = Boolean(c.pool?.not_found)
    if (c.type !== 'treasure') continue
    const t = c.treasure || {}
    const qty = Number(t.qty) || 0
    const behind = gearLeftBehind(t, content, kills)
    const moved = unfound || behind ? 0 : treasureMoving(t)
    if (moved >= qty) continue
    const why = unfound ? POOL_NOT_FOUND_NOTE
      : behind ? `not killed: ${EXCLUSION_REASON_LABELS.left_behind}`
        : [`${qty - moved} ${EXCLUSION_REASON_LABELS[t.state] || 'kept back'}`, t.state_note].filter(Boolean).join(': ')
    notes[c.id] = `${moved} of ${qty} released; ${why}`
  }
  return notes
}

// packagePatch saves the close-out package's rows: an authored row in the content, a
// rolled one's choices on its roll.
export function packagePatch(enc, rows) {
  const byId = new Map(rows.map((c) => [c.id, c]))
  const outcome = (id, was) => {
    const t = byId.get(id)?.treasure
    if (!t) return was
    const o = {
      ...(t.state && t.state !== 'intact' ? { state: t.state } : {}),
      ...(t.state_note ? { state_note: t.state_note } : {}),
      ...(t.qty_moving != null ? { qty_moving: t.qty_moving } : {}),
      ...(t.value_degree ? { value_degree: t.value_degree } : {}),
    }
    return Object.keys(o).length ? o : undefined
  }
  const rolled = Object.fromEntries(
    Object.entries(enc.rolled || {}).map(([tid, rolls]) => [
      tid,
      rolls.map(({ outcomes, ...r }) => {
        const id = `${tid}/${r.id}`
        const keys = new Set([...Object.keys(outcomes || {}), 'loot', ...rows.filter((c) => c.id.startsWith(`${id}/`)).map((c) => c.id.slice(id.length + 1))])
        const next = Object.fromEntries([...keys].map((k) => [k, outcome(k === 'loot' ? id : `${id}/${k}`, outcomes?.[k])]).filter(([, o]) => o))
        return Object.keys(next).length ? { ...r, outcomes: next } : r
      }),
    ]),
  )
  return { content: (enc.content || []).map((c) => byId.get(c.id) ?? c), ...(enc.rolled ? { rolled } : {}) }
}

// pendingRewards: the active variant's treasure and coin rows not yet earned (n4ol),
// for the close-out package to show without counting.
export function pendingRewards(enc) {
  return (variantEncounter(enc || {}).content || []).filter((c) => (c.type === 'treasure' || c.type === 'coin') && pendingReward(enc, c))
}

// `next` in place of the page's `cur`, whose save body is `was`: what the merge left alone stays as
// the page has it, with what only the page knows (an item whose runes are still being added).
function overlay(cur, was, next) {
  if (same(was, next)) return cur
  if ([cur, next].every(Array.isArray) && (was == null || Array.isArray(was))) return overlayRows(cur, was || [], next)
  if (![cur, was, next].every((v) => v && typeof v === 'object' && !Array.isArray(v))) return next
  const sameRef = same(was.ref, next.ref)
  const out = {}
  for (const k of Object.keys(next)) out[k] = k === 'ref' ? (sameRef ? cur.ref : next.ref) : overlay(cur[k], was[k], next[k])
  for (const k of Object.keys(cur)) if (k === '_key' || (k[0] === '_' && sameRef)) out[k] = cur[k]
  return out
}

// hsna2: a list on the page, whose rows have no ids. An item still being added to it is in no save
// body, so it's in neither `was` nor `next`: it stays where it is, whatever they did to the rest.
function overlayRows(cur, was, next) {
  const sent = cur.length === was.length ? cur : cur.filter((x) => hasRef(x) && !x._compose)
  if (sent.length !== was.length) return next
  const used = new Set()
  const out = next.map((x, i) => {
    const j = next.length === was.length ? i : was.findIndex((w, k) => !used.has(k) && same(w, x))
    used.add(j)
    return j < 0 ? x : overlay(sent[j], was[j], x)
  })
  cur.forEach((x, i) => sent.includes(x) || out.splice(i, 0, x))
  return out
}

// 65f2k: the page's rows `cur` with a merged save body's `rows` put into them. What reads the same stays the
// same object, so a field being typed in keeps its focus and its unsaved spaces. `saved` is the
// server's rows, if there is an answer: they have what a save body leaves out (a picture's address).
export function rowsFromInput(cur, rows, saved = []) {
  const row = (among, want) => among.find((r) => r.id === want.id && same(contentInput({ content: [r] })[0], want))
  const theirs = keyed({ content: saved }).content
  const merged = (want) => {
    const mine = cur.find((r) => r.id === want.id)
    const next = row(theirs, want) || keyed({ content: [want] }).content[0]
    return mine ? overlay(mine, contentInput({ content: [mine] })[0], next) : next
  }
  return rows.map((r) => row(cur, r) || merged(r))
}

// The page's room `cur` with a merged save body put into it, the same way.
export function fromInput(cur, input, saved) {
  const now = toEncounterInput(cur)
  const keep = (k, make) => (same(input[k], now[k]) ? cur[k] : make(input[k]))
  const picture = [cur, saved].map((e) => e?.map_image).find((i) => i?.key && i.key === input.map_image?.key)
  const out = { ...cur }
  for (const k of new Set([...Object.keys(now), ...Object.keys(input)])) out[k] = keep(k, (v) => v)
  return {
    ...out,
    content: rowsFromInput(cur.content || [], input.content, saved?.content || []),
    map_image: keep('map_image', (v) => (picture ? { ...picture, ...v } : v)),
    exits: keep('exits', (v) => v.map(withKey)),
    preconditions: keep('preconditions', (v) => v.map(withKey)),
  }
}
