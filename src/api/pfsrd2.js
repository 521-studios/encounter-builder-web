// Client for pfsrd2-data-api (/api/pfsrd2/*) — public game data, same-origin
// through the edge (the shared request() attaches X-Access-Token, which pfsrd2
// ignores). Used to search monsters and load full stat blocks for rendering.
//
// Note: a ref stores the game_id the API returned when it was picked: an md5, or,
// for creatures picked before pfsrd2's content-addressed ids, the old
// "Monsters:3028" / "NPCs:3025" form, which the API still resolves via aliases.
import { bookLine, isOgl } from '../licences.js'
import { request, buildHeaders, bodyHash } from './client.js'
import { getToken } from './token.js'
import { config } from '../config.js'

// Old-form pfsrd2 ids look like "Monsters:2382": the colon is part of the id and
// the API matches on the RAW colon (encoding it to %3A 404s). Encode everything
// else but keep the colon, matching the pfsrd2-display harness.
function gameIdPath(gameId) {
  return encodeURIComponent(gameId).replace(/%3A/gi, ':')
}

// Item content types, shared by the item suggest/trait/facet queries.
const ITEM_TYPES = ['equipment', 'weapons', 'armor', 'shields']

export const pfsrd2 = {
  // The standard character skills (name + key ability) for the skill-check picker.
  listSkills: (opts) => request('GET', '/api/pfsrd2/skills', opts),
  // Autocomplete over monsters + NPCs. The library CreatureSearch calls this as
  // search(q, filters); filters = { traits: string[] } → the API's comma-separated
  // traits param. Returns [{ game_id, name, type, level, edition, ... }].
  // The library calls these as search(q, filters) / suggestTraits(prefix, selected
  // [, context]) / loadFacets(); the trailing `opts` (never passed by the library)
  // is the request DI seam used by tests, mirroring entryFull/applyTemplatePost.
  suggestMonsters: (q, filters = {}, opts = {}) => {
    const params = new URLSearchParams({ q })
    params.append('type', 'monsters')
    params.append('type', 'npcs')
    if (filters.traits?.length) params.set('traits', filters.traits.join(','))
    if (filters.levelMin) params.set('level_min', filters.levelMin)
    if (filters.levelMax) params.set('level_max', filters.levelMax)
    return request('GET', `/api/pfsrd2/search/suggest/unified?${params.toString()}`, opts)
  },
  // Autocomplete over hazards + weather hazards, for the encounter's SEPARATE
  // "add hazard" search (not folded into the monster search). Same result shape as
  // suggestMonsters (game_id, name, type, level); the library CreatureSearch drives
  // it as search(q, filters).
  suggestHazards: (q, filters = {}, opts = {}) => {
    const params = new URLSearchParams({ q })
    params.append('type', 'hazards')
    params.append('type', 'weatherhazards')
    if (filters.levelMin) params.set('level_min', filters.levelMin)
    if (filters.levelMax) params.set('level_max', filters.levelMax)
    return request('GET', `/api/pfsrd2/search/suggest/unified?${params.toString()}`, opts)
  },
  // Autocomplete over afflictions, for the encounter's SEPARATE "add affliction"
  // search: curses + diseases, and poisons (gql1.2.1), which pfsrd2 files as
  // equipment with the poison trait, so they need their own query (a traits filter
  // would drop the curses and diseases). Same result shape as suggestMonsters.
  // agle: one call. affliction=1 keeps equipment to poisons (rows with an
  // affliction block, data-api #110) and leaves curses/diseases whole.
  suggestAfflictions: (q, filters = {}, opts = {}) => {
    const params = new URLSearchParams({ q })
    for (const t of ['curses', 'diseases', 'equipment']) params.append('type', t)
    params.set('affliction', '1')
    if (filters.levelMin) params.set('level_min', filters.levelMin)
    if (filters.levelMax) params.set('level_max', filters.levelMax)
    return request('GET', `/api/pfsrd2/search/suggest/unified?${params.toString()}`, opts)
  },
  // Co-occurring trait typeahead for the CreatureSearch trait filter: only traits
  // that still narrow the current (type + selected) set.
  suggestMonsterTraits: (prefix, selected = [], opts = {}) => {
    const params = new URLSearchParams({ limit: '10' })
    if (prefix) params.set('q', prefix)
    params.append('type', 'monsters')
    params.append('type', 'npcs')
    for (const t of selected) params.append('trait', t)
    return request('GET', `/api/pfsrd2/search/traits?${params.toString()}`, opts)
  },
  // Autocomplete over items. filters = { traits, category, subcategory } from the
  // library ItemSearch. Same result shape as suggestMonsters.
  suggestItems: (q, filters = {}, opts = {}) => {
    const params = new URLSearchParams({ q })
    for (const t of ITEM_TYPES) params.append('type', t)
    if (filters.traits?.length) params.set('traits', filters.traits.join(','))
    if (filters.category) params.set('category', filters.category)
    if (filters.subcategory) params.set('subcategory', filters.subcategory)
    if (filters.levelMin) params.set('level_min', filters.levelMin)
    if (filters.levelMax) params.set('level_max', filters.levelMax)
    return request('GET', `/api/pfsrd2/search/suggest/unified?${params.toString()}`, opts)
  },
  // Co-occurring trait typeahead for the ItemSearch trait filter, narrowed by the
  // active facet (3rd arg { category, subcategory } from the library).
  suggestItemTraits: (prefix, selected = [], context = {}, opts = {}) => {
    const params = new URLSearchParams({ limit: '10' })
    if (prefix) params.set('q', prefix)
    for (const t of ITEM_TYPES) params.append('type', t)
    for (const t of selected) params.append('trait', t)
    if (context.category) params.set('category', context.category)
    if (context.subcategory) params.set('subcategory', context.subcategory)
    return request('GET', `/api/pfsrd2/search/traits?${params.toString()}`, opts)
  },
  // Category → subcategories map for the ItemSearch facet dropdowns.
  loadItemFacets: async (opts = {}) => {
    const params = new URLSearchParams()
    for (const t of ITEM_TYPES) params.append('type', t)
    const data = await request('GET', `/api/pfsrd2/search/facets?${params.toString()}`, opts)
    return data.categories
  },
  // Full creature entry (with schema_version) for CreatureStatBlock. version: that schema's
  // entry, else the latest.
  entryFull: (gameId, { version, ...opts } = {}) =>
    request('GET', `/api/pfsrd2/entries/${gameIdPath(gameId)}/full${version ? `?version=${encodeURIComponent(version)}` : ''}`, opts),
  // A stat-block link's catalog entry (5aq5): { entry, versions }, or { matches: [...] }
  // when several entries share the AoN id.
  entryByAonid: (gameObj, aonid, opts = {}) =>
    request('GET', `/api/pfsrd2/entries/by-aonid/${encodeURIComponent(gameObj)}/${encodeURIComponent(aonid)}`, opts),

  // r8kxw: each named book's own credit line and whether it's under the OGL, { name: { line, ogl } }; null for one we can't get.
  bookRecords: async (names) => {
    // By name: some books share an AoN id (Treasure Vault and its remaster) and some have none. About 250 books in all.
    const list = await request('GET', '/api/pfsrd2/search?type=sources&limit=1000').then((r) => r.results, (e) => (console.warn('no list of books:', e), []))
    return Object.fromEntries(await Promise.all(names.map(async (name) => {
      try {
        const { license } = await pfsrd2.entryFull(list.find((s) => s.name === name).entry_id)
        return [name, { line: bookLine(license, name).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(), ogl: isOgl(license) }]
      } catch (e) {
        console.warn(`no record for ${name}:`, e)
        return [name, null]
      }
    })))
  },

  // Spell autocomplete for the item composer's spell-holder typeahead (a scroll or
  // wand of X). Returns [{ game_id, name, level, ... }]; the apply endpoint enforces
  // the holder's rank/type boundary. Neither holds a cantrip or focus spell (26ypw).
  // tradition: arcane, divine, occult or primal; left out, any (2sbrn).
  suggestSpells: async (q, { tradition, ...opts } = {}) => {
    const params = new URLSearchParams({ q, limit: '10', ...(tradition && { tradition }) })
    params.append('type', 'spells')
    const rows = await request('GET', `/api/pfsrd2/search/suggest/unified?${params.toString()}`, opts)
    return rows?.filter((s) => s.spell_type !== 'focus' && s.spell_type !== 'cantrip')
  },

  // For the library's listTemplates({ get }): get(path) -> parsed JSON, path
  // relative to /api/pfsrd2 (e.g. /search?type=monster_templates&applicable_to=…).
  // Also backs the item-templating GET for fetchEligible({ get }) → the eligible
  // path carries a raw-colon game_id, which this passes through un-encoded (the
  // API matches on the raw colon; %3A 404s), matching applyItemPost below.
  templatesGet: (path, opts = {}) => request('GET', `/api/pfsrd2${path}`, opts),

  // For the library's applyItemEffect({ post }): a SIGNED raw POST to
  // /entries/{item}/apply/{effect}?grade=N that returns the raw Response (the
  // library reads res.ok/json itself). Same OAC signing as applyTemplatePost; the
  // path (with raw-colon game_ids and a grade query) comes from the library.
  applyItemPost: async (path, bodyStr, { tokenProvider = getToken, fetchImpl = fetch } = {}) => {
    const token = await tokenProvider()
    const headers = buildHeaders(token, { json: true })
    headers['x-amz-content-sha256'] = await bodyHash(bodyStr)
    return fetchImpl(`${config.apiBase}/api/pfsrd2${path}`, {
      method: 'POST',
      headers,
      body: bodyStr,
    })
  },

  // For the library's applyTemplate({ post }): a SIGNED raw POST to
  // /templates/apply that returns the raw Response (the library parses the
  // multipart body itself). Same OAC signing as request(); it doesn't throw —
  // applyTemplate checks res.ok.
  applyTemplatePost: async (bodyStr, { tokenProvider = getToken, fetchImpl = fetch } = {}) => {
    const token = await tokenProvider()
    const headers = buildHeaders(token, { json: true })
    headers['x-amz-content-sha256'] = await bodyHash(bodyStr)
    return fetchImpl(`${config.apiBase}/api/pfsrd2/templates/apply`, {
      method: 'POST',
      headers,
      body: bodyStr,
    })
  },
}
