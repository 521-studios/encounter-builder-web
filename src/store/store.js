// store — the app's single source of truth for encounters/chapters/settings,
// with a swappable backend. This is the unification the app is converging on
// (rtd8): both the authed app and the no-sign-in builder run on ONE store; only
// the backend differs.
//
//   local backend  → localStore (localStorage), used when isAnon()
//   api backend    → encounter-builder-api via request() (bearer), otherwise
//
// rtd8a (this pass) makes the store the READ source: get() is read-through
// (served from the in-memory cache, else fetched and cached), list() refreshes
// the cache, and mutations write through to both the backend and the cache.
// Writes are still synchronous-through here — the editor's own debounced autosave
// still drives them; rtd8b moves that debounce into a flush layer so writes go
// optimistic/async. The public api/{encounters,chapters,settings}.js modules are
// thin re-exports of this store, so components are unchanged.
import { request, writing, forgetWrites } from '../api/client.js'
import { isAnon } from '../api/anon.js'
import { localStore, localUnsaved, onLocalUnsaved, keepOmitted } from './localStore.js'
import { notOpen } from '../access.js'
import { buildInput, contentInput, keyed } from '../model.js'
import { BASE, MERGED, saveOver, stamp, OVER } from '../revs.js'
import { partyFields } from '../party.js'
import { fillEntryIds, knownIds } from '../entryIds.js'
import { addBothChanged, bothChangedRooms, dropBothChanged, forgetBothChanged } from '../bothChanged.js'

const enc = encodeURIComponent

// oxgu.2: the SPA works in a context, a module (authoring) or a run (one group's
// play-through of a module). Components still pass a single opaque id (`cid`); the
// App registers what it stands for here, and the paths are derived from that.
// Authored content (encounter create/delete, chapters, settings, map uploads) always
// lives on the module; a run reads its encounters merged with play state.
const contexts = new Map() // cid -> { moduleId, runId? }
export function registerContext(cid, { moduleId, runId } = {}) {
  contexts.set(String(cid), { moduleId, runId })
}
// An id nobody registered is read as a bare module id.
const ctxOf = (cid) => contexts.get(String(cid)) || { moduleId: String(cid) }
export const modBase = (cid) => `/api/app/modules/${enc(ctxOf(cid).moduleId)}`
const runBase = (cid) => {
  const { runId } = ctxOf(cid)
  if (!runId) throw new Error('this needs a run; a module has no play state')
  return `/api/app/runs/${enc(runId)}`
}
// Reads: a run's merged view when there is one, else the module's.
const readBase = (cid) => (ctxOf(cid).runId ? `${runBase(cid)}/encounters` : `${modBase(cid)}/encounters`)
const encBase = (cid) => `${modBase(cid)}/encounters`
const chBase = (cid) => `${modBase(cid)}/chapters`
const setBase = (cid) => `${modBase(cid)}/settings`
const playBase = (cid) => `${runBase(cid)}/encounters`

// 65f2k: what a save sends of a chapter, the settings and a module, as read. A page sends all of
// it each time, so that what it leaves alone is known not to be its change.
export function mapSaveFields(map_positions, map_image) {
  if (!map_image) return { map_positions, map_image: null }
  const { key, width, height, rotation, scale } = map_image // the API refuses the url it answers
  return { map_positions, map_image: { key, width, height, rotation, scale } }
}
export const chapterInput = (c) => ({ name: c.name, order: c.order, ...partyFields(c), source: c.source || null, content: contentInput(c), ...mapSaveFields(c.map_positions ?? {}, c.map_image) })
export const settingsInput = (s) => ({ ...partyFields(s), ...(s.edition ? { edition: s.edition } : {}), content: contentInput(s) })
export const moduleInput = (m) => ({ name: m.name, source: m.source?.name ? m.source : null })

// A room as the API answers it, with the entry ids its older refs lack.
const readRoom = async (answer) => stamp(await fillEntryIds(await answer))

// The API backend: the request()-based CRUD (the authed path, verbatim). Async.
const apiBackend = {
  encounters: {
    list: async (cid, opts = {}) => (await fillEntryIds(await request('GET', readBase(cid), opts)))?.map(stamp),
    get: async (cid, id, opts = {}) => readRoom(request('GET', `${readBase(cid)}/${enc(id)}`, opts)),
    create: async (cid, input, opts = {}) => readRoom(request('POST', encBase(cid), { body: input, ...opts })),
    // A run writes play state only (an authored change is a 400), so an edit made in
    // a run saves the content to the module first, then the play state to the run.
    // The module ignores play fields; the run then sees no authored change.
    // `from` is the page's copy that input was made of: someone else's changes since are merged (65f2k).
    update: (cid, id, input, { from, ...opts } = {}) => saveOver(from, input, {
      put: async (body) => fillEntryIds(await apiBackend.encounters.put(cid, id, body, opts)),
      toInput: (rec) => buildInput(keyed(rec)),
      withIds: knownIds,
      // The module's answer has no play state, which would read as someone clearing the run's.
      fresh: async (current) => fillEntryIds(await (ctxOf(cid).runId && !current.run_id ? request('GET', `${readBase(cid)}/${enc(id)}`, opts) : current)),
    }),
    put: async (cid, id, input, opts = {}) => {
      const saved = await request('PUT', `${encBase(cid)}/${enc(id)}`, { body: input, ...opts })
      if (!ctxOf(cid).runId) return saved
      // gql1.8: the module's save may add gear lines (a new loadout item), so the run
      // gets the module's content as saved, with this edit's own rows (their play state).
      const mine = new Map((input.content || []).map((c) => [c.id, c]))
      const content = saved?.content ? saved.content.map((c) => mine.get(c.id) ?? c) : input.content
      return request('PUT', `${playBase(cid)}/${enc(id)}`, { body: { ...input, content, ...(input.rev && { rev: saved.rev }) }, ...opts })
    },
    // A run deletes through /runs so its own release receipt doesn't block it; only
    // another run's release does. A module deletes on the module.
    remove: (cid, id, opts = {}) =>
      request('DELETE', `${ctxOf(cid).runId ? playBase(cid) : encBase(cid)}/${enc(id)}`, opts),
    release: async (cid, id, opts = {}) => {
      // force=true releases past the draft→done completeness gate (rvd4); the API
      // reads it off the query string, not the body.
      const { force, ...rest } = opts
      return readRoom(request('POST', `${playBase(cid)}/${enc(id)}/release${force ? '?force=true' : ''}`, rest))
    },
    // Re-push a released encounter's loot to party-treasure (same client_ulid, so
    // a push that did land is replayed, not duplicated). API-only: anon has no
    // party-treasure, and the editor hides the control there.
    retryRelease: async (cid, id, opts = {}) => readRoom(request('POST', `${playBase(cid)}/${enc(id)}/release/retry`, opts)),
    // we5k.2.3: push the encounter's monsters into the lets-roll game (an upsert,
    // so a re-push syncs). API-only; the editor hides it when not wired up.
    pushCombat: async (cid, id, opts = {}) => readRoom(request('POST', `${playBase(cid)}/${enc(id)}/push-combat`, opts)),
    // we5k.2.4: the GM marks one creature killed or alive (server-stamped).
    markKill: (cid, id, key, killed, opts = {}) =>
      request('POST', `${playBase(cid)}/${enc(id)}/kills`, { body: { eb_monster_key: key, killed }, ...opts }),
  },
  chapters: {
    list: async (cid, opts = {}) => (await request('GET', chBase(cid), opts))?.map(stamp),
    create: async (cid, input, opts = {}) => stamp(await request('POST', chBase(cid), { body: input, ...opts })),
    update: (cid, id, input, { from, ...opts } = {}) => saveOver(from, input, {
      put: (body) => request('PUT', `${chBase(cid)}/${enc(id)}`, { body, ...opts }),
      toInput: chapterInput,
    }),
    remove: (cid, id, opts = {}) => request('DELETE', `${chBase(cid)}/${enc(id)}`, opts),
  },
  settings: {
    get: async (cid, opts = {}) => stamp(await request('GET', setBase(cid), opts)),
    put: (cid, input, { from, ...opts } = {}) => saveOver(from, input, { put: (body) => request('PUT', setBase(cid), { body, ...opts }), toInput: settingsInput }),
  },
  module: {
    put: (cid, input, { from, ...opts } = {}) => saveOver(from, input, { put: (body) => request('PUT', modBase(cid), { body, ...opts }), toInput: moduleInput }),
  },
}

// The local backend: localStore, adapted to the (campaignId, …) signature the
// store calls with (the single synthetic campaign makes campaignId a no-op).
// Synchronous — the store awaits both backends uniformly (await of a value is fine).
const localBackend = {
  encounters: {
    list: () => fillEntryIds(localStore.encounters.list()),
    get: (_cid, id) => fillEntryIds(localStore.encounters.get(id)),
    create: (_cid, input) => localStore.encounters.create(input),
    update: (_cid, id, input) => localStore.encounters.update(id, input),
    remove: (_cid, id) => localStore.encounters.remove(id),
    release: (_cid, id) => fillEntryIds(localStore.encounters.release(id)),
    markKill: (_cid, id, key, killed) => localStore.encounters.markKill(id, key, killed),
  },
  chapters: {
    list: () => localStore.chapters.list(),
    create: (_cid, input) => localStore.chapters.create(input),
    update: (_cid, id, input) => localStore.chapters.update(id, input),
    remove: (_cid, id) => localStore.chapters.remove(id),
  },
  settings: {
    get: () => localStore.settings.get(),
    put: (_cid, input) => localStore.settings.put(input),
  },
}

const backend = () => (isAnon() ? localBackend : apiBackend)

// Per-campaign cache: the working set the store serves reads from. encounters are
// keyed by id (string); settings is a single value (undefined = not yet loaded).
const cache = new Map() // campaignId -> { encounters: Map<id, rec>, settings: value|undefined }
function slice(cid) {
  const key = String(cid)
  let s = cache.get(key)
  if (!s) {
    s = { encounters: new Map(), settings: undefined }
    cache.set(key, s)
  }
  return s
}

// Clear cached records AND their flush metadata (timers/dirty/handlers), so a
// sign-out / mode switch can't leave a stale 'Save failed' or leak meta entries.
// cid omitted → clear everything; also used for test isolation.
export function resetStore(cid) {
  if (cid == null) {
    cache.clear()
    resetFlush()
    forgetWrites()
    forgetBothChanged()
    return
  }
  cache.delete(String(cid))
  const prefix = `${String(cid)}::`
  for (const [k, x] of meta) {
    if (k.startsWith(prefix)) {
      if (x.timer) clearTimeout(x.timer)
      meta.delete(k)
    }
  }
}

// ─── flush layer (rtd8b / rtd8b-2): optimistic write-behind, generic over entity ───
//
// An entity's edit() holds the working copy on the flush record (x.record) and
// debounces a backend write via a per-entity persist fn; the read cache is warmed
// by that persist at flush time (not by edit itself), so a concurrent list()
// replacing the cache can't clobber a dirty edit. This is the forward-compatible
// store-first seam: today a component mirrors its local state into edit() on each
// keystroke; later it drops local state and mutates the store directly, with the
// flush layer unchanged.
//
// Per-record flush state (saved|unsaved|saving|error|unstored) is observable via
// subscribeFlush + flushState(key), for the Saving… indicator today and the record
// itself under store-first later. handlers.{onSaved,onError} carry the app-callback
// logic (sidebar refresh / error banner) that stays in the component for now; the
// flush mechanics (debounce, mid-flight coalescing, retry-on-next-edit, flush-on-
// leave) live here and are shared by encounters, chapters, and settings.
// Save-indicator labels, shared by every persist-on-change surface.
export const SAVE_LABEL = { saving: 'Saving…', unsaved: 'Unsaved…', error: 'Save failed', unstored: 'Not saved: this browser’s storage is full or blocked', saved: 'Saved' }
export const MERGED_LABEL = 'Saved, with changes from somewhere else'
export const saveFailed = (state) => state === 'error' || state === 'unstored'

// Flush keys — all prefixed by `${cid}::` so resetStore(cid) prunes a campaign's
// whole flush set in one sweep, regardless of entity.
export const encKey = (cid, id) => `${String(cid)}::enc::${String(id)}`
// 65f2k: after a save made outside the room's own page (a move to another chapter), keep what lost.
export const noteLost = (cid, saved) => addBothChanged({ key: encKey(cid, saved.id), cid, id: saved.id, name: saved.name }, saved[MERGED]?.lost || [])
export const chKey = (cid, id) => `${String(cid)}::ch::${String(id)}`
export const setKey = (cid) => `${String(cid)}::set`
export const modKey = (cid) => `${String(cid)}::mod`

const AUTOSAVE_MS = 800
const meta = new Map() // key -> { dirty, saving, state, timer, record, persist, onSaved, onError }
const flushListeners = new Set()
function metaOf(key) {
  let x = meta.get(key)
  if (!x) {
    x = { dirty: false, saving: false, state: 'saved', timer: null, record: null, persist: null, onSaved: null, onError: null, waiters: [] }
    meta.set(key, x)
  }
  return x
}
function notifyFlush() {
  for (const l of flushListeners) l()
}
onLocalUnsaved(notifyFlush)
function setFlushState(x, state) {
  if (x.state !== state) {
    x.state = state
    notifyFlush()
  }
}

export function subscribeFlush(listener) {
  flushListeners.add(listener)
  return () => flushListeners.delete(listener)
}
// 'unstored' (o4y9): no sign-in, and the browser didn't take the last write. It's only in memory.
export function flushState(key) {
  const state = meta.get(key)?.state || 'saved'
  return state === 'saved' && isAnon() && localUnsaved() ? 'unstored' : state
}
// Test isolation: drop timers + flush metadata.
export function resetFlush() {
  for (const x of meta.values()) if (x.timer) clearTimeout(x.timer)
  meta.clear()
  held.clear()
}

// The coalescing save loop, generic over the entity: read the freshest working
// copy (x.record, set synchronously by flushEdit — immune to a concurrent list()
// replacing a read cache) each pass so overlapping edits can't reorder; persist
// via the entity's x.persist; on failure keep dirty (retry on next edit) and
// surface via x.onError.
// A flush already in flight returns its promise, so flushNow() callers (markKill)
// wait for the write that's landing, including edits it picks up on the way.
function runFlush(key) {
  const x = metaOf(key)
  if (x.saving) return x.inflight
  if (!x.dirty || x.shut) return Promise.resolve() // shut, 04mpl.6: refused as the app is closed to them, so only their next edit sends it again
  x.inflight = flushLoop(x)
  return x.inflight
}
// 94yz: the server won't take Monster Lab's record or a creature that big, so sending it again
// is no use. Any other 400 or 422 is about something else in the encounter (no name yet, say),
// and the change is saved once that's put right.
export const refused = (e) => e?.status === 413 || (e?.status === 400 && /lab_record/.test(e.body?.error))
async function flushLoop(x) {
  let waiting = []
  x.saving = true
  setFlushState(x, 'saving')
  try {
    while (x.dirty) {
      x.dirty = false
      const rec = x.record
      if (rec == null) break // removed/cancelled mid-flush — nothing to persist
      waiting = x.waiters
      x.waiters = []
      const saved = await x.persist(rec)
      if (saved?.[OVER]) Object.assign(x, { last: saved, over: new Set([...(x.over || []), ...saved[OVER]]) })
      waiting.forEach((w) => w.resolve())
      waiting = []
      x.onSaved && x.onSaved(saved)
    }
    setFlushState(x, 'saved')
  } catch (e) {
    // Keep a trace: the 'error' state + banner are static (a stale label), so the
    // specific failure — 401 vs 422 vs network — is otherwise observable nowhere.
    console.error('flush failed:', e)
    x.dirty = true // retry on the next edit, not on a timer
    setFlushState(x, 'error')
    x.waiters = [...waiting, ...x.waiters]
    if (refused(e)) x.waiters.splice(0).forEach((w) => w.reject(e))
    x.shut = notOpen(e)
    x.onError && x.onError(e)
  } finally {
    x.saving = false
    notifyFlush()
  }
}

// Generic optimistic edit: store the working copy + the entity's persist fn +
// handlers, mark dirty, debounce the write. flushNow forces it; flushCancel drops
// it. Entity wrappers (encounters/chapters/settings .edit) provide persist.
function flushEdit(key, record, { persist, from, onSaved, onError }) {
  const x = metaOf(key)
  x.record = record
  x.from = from
  x.persist = persist
  x.onSaved = onSaved
  x.onError = onError
  x.dirty = true
  x.shut = false
  if (x.state !== 'saving') setFlushState(x, 'unsaved')
  if (x.timer) clearTimeout(x.timer)
  x.timer = setTimeout(() => runFlush(key), AUTOSAVE_MS)
}
// An edit that hasn't been saved yet: waiting, or failed; and with one on its way out, { record, from }.
export const dirtyEdit = (key) => Boolean(meta.get(key)?.dirty)
export function pendingEdit(key) {
  const x = meta.get(key)
  return x && (x.dirty || x.saving) ? x : null
}
// `rec`, or what this browser has saved over it since: a list read before a save may answer after it.
export function newestOf(key, rec) {
  const x = meta.get(key)
  return x?.over?.has(rec?.rev ?? rec?.[BASE]?.rec.rev) ? x.last : rec // a module's context has no rev of its own
}
function flushNow(key) {
  const x = metaOf(key)
  if (x.timer) {
    clearTimeout(x.timer)
    x.timer = null
  }
  return runFlush(key)
}
// 94yz: resolves once the edit just made is saved, and rejects if the server refuses it. A save
// that fails any other way is tried again with the next edit, so this keeps waiting.
const whenSaved = (key) => new Promise((resolve, reject) => metaOf(key).waiters.push({ resolve, reject }))

// 94yz: a change that isn't in the store yet (Monster Lab is still working it out) counts as
// unsaved. Returns what ends that; its stall() says that Monster Lab isn't answering.
const held = new Set()
export function holdUnsaved() {
  const h = {}
  held.add(h)
  notifyFlush()
  const end = () => {
    held.delete(h)
    notifyFlush()
  }
  end.stall = () => {
    h.stalled = true
    notifyFlush()
  }
  return end
}
export const anyHeld = () => held.size > 0
export const anyStalled = () => [...held].some((h) => h.stalled)

// byy2: leaving the page. A save can't finish during unload (it awaits the token and the
// body hash, and a run's save is two requests), so hidden tabs save at once, which is all
// a phone gets, and closing with anything unsaved asks first. The save also starts then,
// so it lands if the GM stays. With no sign-in the save is a synchronous localStorage
// write, so only one that failed asks.
//
// onLeave: a component holding edits back from the store (the map's layout) hands them over.
const leaving = new Set()
export function onLeave(fn) {
  leaving.add(fn)
  return () => leaving.delete(fn)
}
export function saveAll() {
  for (const fn of leaving) fn()
  return Promise.all([...meta].filter(([, x]) => x.dirty || x.saving).map(([key]) => flushNow(key)))
}
const unsaved = () => held.size > 0 || bothChangedRooms().length > 0 || localUnsaved() || (!isAnon() && (writing() || [...meta.values()].some((x) => x.dirty || x.saving)))
// Save before Stop or Sign out, without hanging on a stuck save. False when something is still unsaved.
export async function savedAll(ms = 5000) {
  let timer
  await Promise.race([saveAll(), new Promise((r) => (timer = setTimeout(r, ms)))])
  clearTimeout(timer)
  for (const fn of leaving) fn() // what those saves' answers held back
  return !unsaved()
}
export function guardUnload(win = window) {
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState === 'hidden') saveAll()
  })
  win.addEventListener('beforeunload', (e) => {
    saveAll()
    if (unsaved()) e.preventDefault()
  })
}
// 04mpl.6: what every edit that isn't saved changed, as text for someone to copy.
export function unsavedText() {
  // { path: [words, value] } of all that's in a record but its own bookkeeping. A row is known by its id.
  const walk = (v, path = [], words = [], out = new Map()) => {
    if (v && typeof v === 'object') {
      Object.entries(v).forEach(([k, x]) => Array.isArray(v) ? walk(x, [...path, x?.id ?? k], words, out) : /(^|_)(id|key|rev|url|at)$/.test(k) || walk(x, [...path, k], [...words, k.replace(/_/g, ' ')], out))
    } else if (v != null) out.set(JSON.stringify(path), [words.slice(-2).join(' '), v])
    return out
  }
  return [...meta.values()].filter((x) => x.dirty && x.record).map((x) => {
    const was = walk((x.from || x.record)[BASE]?.rec)
    const lines = [...walk(x.record)].filter(([path, [, v]]) => v !== '' && v !== was.get(path)?.[1]).map(([, [words, v]]) => `${words}: ${v}`)
    return lines.length ? [x.record.name, ...lines].filter(Boolean).join('\n') : ''
  }).filter(Boolean).join('\n\n')
}
// Returns the save already in flight (or a resolved promise): it can't be called
// back, so a caller deleting the record awaits it, or its PUT can land after the
// DELETE and 404 (h1dc).
function flushCancel(key) {
  const x = metaOf(key)
  if (x.timer) {
    clearTimeout(x.timer)
    x.timer = null
  }
  x.dirty = false
  setFlushState(x, 'saved')
  return x.saving ? x.inflight : Promise.resolve()
}

export const store = {
  encounters: {
    // Fresh from the backend; replaces the cached working set for this campaign.
    async list(cid, opts) {
      const arr = await backend().encounters.list(cid, opts)
      slice(cid).encounters = new Map((arr || []).map((e) => [String(e.id), e]))
      return arr
    },
    // Read-through: the unsaved working copy if this record is mid-edit, else the
    // cached record, else fetch and cache. fresh: fetch it even so (someone else may have
    // changed it, 65f2k), and use the cached one only if that fails or takes too long.
    async get(cid, id, { fresh = false, ...opts } = {}) {
      const dx = meta.get(encKey(cid, id))
      // Or a room opened again would show itself from before. Not for long, on a bad connection.
      if (dx?.saving) await Promise.race([dx.inflight, new Promise((r) => setTimeout(r, 3000))])
      if (dx?.saving && dx.record) return dx.record
      if (dx?.dirty && dx.record) return dx.record // don't serve a stale record over unsaved edits
      const s = slice(cid)
      const k = String(id)
      const was = s.encounters // a list replaces it; a save only the room in it
      const had = was.get(k)
      if (had && !fresh) return had
      // An edit made meanwhile is newer than this answer, and so is a save.
      const edited = () => { const x = meta.get(encKey(cid, id)); return x?.dirty ? x.record : null }
      const kept = () => edited() ?? s.encounters.get(k) ?? had
      let timer
      let late = false
      const read = async () => {
        const r = await backend().encounters.get(cid, id, opts)
        if (late || edited() || (s.encounters === was && was.get(k) !== had)) return kept()
        s.encounters.set(k, r)
        return r
      }
      try {
        if (!had) return await read()
        return await Promise.race([read(), new Promise((r) => { timer = setTimeout(() => { late = true; r(kept()) }, 1500) })])
      } catch (e) {
        if (e?.status === 404) dropBothChanged(encKey(cid, id)) // someone deleted it: there's nothing left to choose
        if (had && !(e?.status < 500)) return kept() // no connection, or the API is down
        throw e
      } finally {
        clearTimeout(timer)
      }
    },
    // Write-through: persist, then reflect the returned record in the cache.
    async create(cid, input, opts) {
      const rec = await backend().encounters.create(cid, input, opts)
      slice(cid).encounters.set(String(rec.id), rec)
      return rec
    },
    async update(cid, id, input, opts) {
      const x = metaOf(encKey(cid, id))
      const waiting = x.dirty ? [] : x.waiters.splice(0) // an edit still pending isn't in input
      let rec
      try {
        rec = await backend().encounters.update(cid, id, input, opts)
      } catch (e) {
        x.waiters.unshift(...waiting) // the caller hands the edit back to autosave, which settles them
        throw e
      }
      waiting.forEach((w) => w.resolve())
      slice(cid).encounters.set(String(id), rec)
      return rec
    },
    async remove(cid, id, opts) {
      const r = await backend().encounters.remove(cid, id, opts)
      slice(cid).encounters.delete(String(id))
      dropBothChanged(encKey(cid, id))
      return r
    },
    async release(cid, id, opts) {
      const rec = await backend().encounters.release(cid, id, opts)
      slice(cid).encounters.set(String(id), rec)
      return rec
    },
    async retryRelease(cid, id, opts) {
      const rec = await apiBackend.encounters.retryRelease(cid, id, opts)
      slice(cid).encounters.set(String(id), rec)
      return rec
    },
    async markKill(cid, id, key, killed, opts) {
      const rec = await backend().encounters.markKill(cid, id, key, killed, opts)
      // The answer waits on Let's Roll, so an edit saved meanwhile isn't in it: keep only this kill.
      const { encounters } = slice(cid)
      const had = encounters.get(String(id))
      const kill = rec.kills?.[key]
      const newer = Date.parse(had?.kills?.[key]?.at) > Date.parse(kill?.at) // a later toggle answered first
      if (had && !newer) encounters.set(String(id), { ...had, kills: { ...had.kills, [key]: kill } })
      return rec
    },
    async pushCombat(cid, id, opts) {
      const rec = await apiBackend.encounters.pushCombat(cid, id, opts)
      slice(cid).encounters.set(String(id), rec)
      return rec
    },

    // Optimistic edit: mirror the working copy into the store and debounce the
    // backend write. handlers.{onSaved,onError} are refreshed each call so the
    // flush uses the latest closures. rtd8b's write path — the editor calls this
    // on every change instead of PUTting on a timer itself. persist keeps the read
    // cache warm and writes the saved record through so a post-flush get() isn't
    // stale; the working copy lives on the flush record (immune to list() clobber).
    edit(cid, id, record, handlers = {}) {
      flushEdit(encKey(cid, id), record, {
        persist: async (rec) => {
          const saved = await backend().encounters.update(cid, id, buildInput(rec), { from: rec })
          slice(cid).encounters.set(String(id), saved)
          return saved
        },
        onSaved: handlers.onSaved,
        onError: handlers.onError,
      })
    },
    // Flush a pending edit now (leaving the editor); safe when nothing is pending.
    flush: (cid, id) => flushNow(encKey(cid, id)),
    unsaved: (cid, id) => dirtyEdit(encKey(cid, id)),
    whenSaved: (cid, id) => whenSaved(encKey(cid, id)),
    // Drop a pending debounced flush without persisting — for callers that take
    // over the write (release) or make it moot (delete). Resolves once a save
    // already in flight has finished; a delete awaits it.
    cancel: (cid, id) => flushCancel(encKey(cid, id)),
  },
  // Chapters have no per-record read (only list), so they pass through — list is
  // always fresh, mutations are awaited. (The sidebar re-lists after each.) These
  // are async so a caller always gets a thenable: the local backend returns sync
  // values, and callers do `chapters.list(cid).then(...)`.
  chapters: {
    list: async (cid, opts) => backend().chapters.list(cid, opts),
    create: async (cid, input, opts) => backend().chapters.create(cid, input, opts),
    update: async (cid, id, input, opts) => backend().chapters.update(cid, id, input, opts),
    remove: async (cid, id, opts) => backend().chapters.remove(cid, id, opts),
    // Optimistic edit for the chapter detail (full-replace PUT of the built input).
    edit(cid, id, input, handlers = {}) {
      const x = meta.get(chKey(cid, id))
      const pending = x?.dirty || x?.saving ? x.record : null // or a text edit would replace an unsaved map one
      flushEdit(chKey(cid, id), keepOmitted(pending, input), {
        persist: (rec) => backend().chapters.update(cid, id, rec, { from: handlers.from }),
        from: handlers.from,
        onSaved: handlers.onSaved,
        onError: handlers.onError,
      })
    },
    flush: (cid, id) => flushNow(chKey(cid, id)),
    cancel: (cid, id) => flushCancel(chKey(cid, id)),
  },
  settings: {
    async get(cid, opts) {
      const s = slice(cid)
      if (s.settings !== undefined) return s.settings
      const v = await backend().settings.get(cid, opts)
      s.settings = v
      return v
    },
    async put(cid, input, opts) {
      const v = await backend().settings.put(cid, input, opts)
      slice(cid).settings = v
      return v
    },
    // Optimistic edit for the campaign-settings detail (one record per campaign,
    // no id). persist writes through the settings cache.
    edit: (cid, input, handlers = {}) =>
      flushEdit(setKey(cid), input, {
        persist: async (rec) => {
          const v = await backend().settings.put(cid, rec, { from: handlers.from })
          slice(cid).settings = v
          return v
        },
        from: handlers.from,
        onSaved: handlers.onSaved,
        onError: handlers.onError,
      }),
    flush: (cid) => flushNow(setKey(cid)),
    cancel: (cid) => flushCancel(setKey(cid)),
  },
  // The module's own name and book (a full replace). API-only: the no-sign-in builder has no modules.
  module: {
    edit: (cid, input, handlers = {}) =>
      flushEdit(modKey(cid), input, {
        persist: (rec) => apiBackend.module.put(cid, rec, { from: handlers.from }),
        from: handlers.from,
        onSaved: handlers.onSaved,
        onError: handlers.onError,
      }),
    flush: (cid) => flushNow(modKey(cid)),
    cancel: (cid) => flushCancel(modKey(cid)),
    pending: (cid) => pendingEdit(modKey(cid))?.record ?? null,
  },
}
