// localStore — the in-browser source of truth for the no-sign-in encounter
// builder. It implements the same method surface as the encounters/chapters/
// settings API clients, but reads/writes a single localStorage blob
// instead of the server. The API clients delegate here when isAnon() (see
// api/anon.js), so every existing component keeps working unchanged.
//
// Shape parity matters: the editor reads back `saved.id/name/chapter_id/status`
// and ChapterTree reads `enc.id` on create, so these methods MINT ids and echo
// full, server-shaped records — they are not no-ops. Ids are client-minted
// UUIDs (crypto.randomUUID, already used in model.js); the server's own id
// algorithm is opaque and never depended on.
//
// This is the shared "store" the project is converging on — today filled from
// localStorage for anon; a later pass fills it from the API for the authed app
// too. See the project_quick_encounter_builder memory.

const STORAGE_KEY = 'eb:anon:v1'

// The quick tool has no campaign/chapter ceremony: one synthetic campaign holds
// a flat list of encounters. am_gm kept from when lets-roll games listed it.
export const LOCAL_CAMPAIGN = { id: 'local', name: 'My Encounters', gm_user_id: 'local', am_gm: true }

const uuid = () => crypto.randomUUID()

// A fresh encounter's server-supplied defaults, so list/get records are
// well-formed even before the editor has touched every field.
const encounterDefaults = () => ({
  status: 'prepared',
  currency: {},
  content: [], // the single ordered Encounter authoring list
  exits: [],
  preconditions: [],
})

function emptyState() {
  return { encounters: {}, chapters: {}, settings: {} }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyState()
    const parsed = JSON.parse(raw)
    return {
      encounters: parsed.encounters || {},
      chapters: parsed.chapters || {},
      settings: parsed.settings || {},
    }
  } catch {
    // Corrupt blob or storage unavailable (private mode) — start clean rather
    // than crash the app.
    return emptyState()
  }
}

let state = load()
let unsaved = false
export const localUnsaved = () => unsaved // the last write failed: closing the tab loses it
let onChange = () => {}
export const onLocalUnsaved = (fn) => (onChange = fn) // told when that changes

function persist() {
  const was = unsaved
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    unsaved = false
  } catch {
    // Quota/private mode: keep working from in-memory state; the session's work
    // just won't survive a reload. Non-fatal by design.
    unsaved = true
  }
  if (unsaved !== was) onChange()
}

// 04mpl.6: everything kept here, as the text of a file, or null when there's nothing made yet.
export const savedWork = () => {
  const kept = load()
  return Object.keys(kept.encounters).length || Object.keys(kept.chapters).length || kept.settings.content?.length ? JSON.stringify(kept, null, 2) : null
}

// Reset — used by tests and (later) a "clear my work" control.
export function resetLocalStore() {
  state = emptyState()
  persist()
}

// A chapter update keeps these when they're left out, as the API does: the text and the
// map are saved by separate callers. Leaving out the party's fields clears them.
export function keepOmitted(prev, input) {
  const kept = {}
  for (const k of ['order', 'source', 'map_positions', 'map_image']) if (prev && k in prev) kept[k] = prev[k]
  return { ...kept, ...input }
}

export const localStore = {
  encounters: {
    list: () => Object.values(state.encounters),
    get: (id) => {
      const e = state.encounters[id]
      if (!e) throw new Error(`encounter ${id} not found`)
      return e
    },
    create: (input = {}) => {
      // Defensive: a create is always prepared — force it, so any status a caller
      // happened to pass in the input can't override the server-owned field.
      const rec = { ...encounterDefaults(), ...input, id: uuid(), status: 'prepared' }
      state.encounters[rec.id] = rec
      persist()
      return rec
    },
    update: (id, input = {}) => {
      // Full replace (PUT semantics), but preserve id; like the API, a save may
      // move status among prepared/executing/complete but never into or out of
      // released (that's release()).
      const prev = state.encounters[id]
      const keep = prev?.status === 'released' || !input.status || input.status === 'released'
      const rec = { ...input, id, status: keep ? prev?.status || 'prepared' : input.status }
      if (prev?.kills) rec.kills = prev.kills // like the API: only markKill changes kills (we5k.2.4)
      state.encounters[id] = rec
      persist()
      return rec
    },
    remove: (id) => {
      delete state.encounters[id]
      persist()
      return null
    },
    // we5k.2.4: mark creature `key` ("<content item id>:<n>") killed or alive.
    markKill: (id, key, killed) => {
      const prev = state.encounters[id]
      if (!prev) throw new Error(`encounter ${id} not found`)
      const rec = { ...prev, kills: { ...prev.kills, [key]: { killed, at: new Date().toISOString(), source: 'eb' } } }
      state.encounters[id] = rec
      persist()
      return rec
    },
    release: (id) => {
      const prev = state.encounters[id]
      if (!prev) throw new Error(`encounter ${id} not found`)
      const rec = { ...prev, status: 'released' }
      state.encounters[id] = rec
      persist()
      return rec
    },
  },

  chapters: {
    list: () => Object.values(state.chapters),
    create: (input = {}) => {
      const rec = { ...input, id: uuid() }
      state.chapters[rec.id] = rec
      persist()
      return rec
    },
    update: (id, input = {}) => {
      const rec = { ...keepOmitted(state.chapters[id], input), id }
      state.chapters[id] = rec
      persist()
      return rec
    },
    remove: (id) => {
      delete state.chapters[id]
      persist()
      return null
    },
  },

  settings: {
    get: () => state.settings || {},
    put: (input = {}) => {
      state.settings = { ...input }
      persist()
      return state.settings
    },
  },
}
