// oxgu.2: what the app is working in. A module is authored content; a run is one
// group's play-through of a module (status, kills, releases). The context's `id` is
// the opaque key every component passes to the store as `campaignId`, and the URL
// carries it (router.js). Building one registers its paths with the store.
import { api } from './api/client.js'
import { isAnon } from './api/anon.js'
import { registerContext } from './store/store.js'
import { LOCAL_CAMPAIGN } from './store/localStore.js'
import { BASE, stamp } from './revs.js'
import { lineageOf } from './adapted.js'

export function moduleContext(m) {
  const ctx = { id: `module:${m.id}`, kind: 'module', name: m.name, moduleId: m.id, source: m.source || null, access: m.access || 'owner', ownerName: m.owner_name || '',
    via: m.via || '', open: m.open || null, othersWork: m.others_work || [], credits: m.credits || [], adaptedFrom: m.adapted_from || [],
    ...(m.rev && { [BASE]: stamp(m)[BASE] }) } // what its name and book were saved as (65f2k)
  registerContext(ctx.id, ctx)
  return ctx
}

// zo82: moduleSource is the module's book, shown on the run's title bar. lineage: lineageOf its module, for
// printing (x7072), or null if that couldn't be read.
export function runContext(r, moduleName = '', moduleSource = null, lineage = null) {
  const ctx = {
    id: `run:${r.id}`,
    kind: 'run',
    name: r.name,
    moduleId: r.module_id,
    runId: r.id,
    moduleName,
    moduleSource: moduleSource?.name ? moduleSource : null,
    lineage,
    letsRollGameId: r.lets_roll_game_id || '',
    partyId: r.party_id || '',
  }
  registerContext(ctx.id, ctx)
  return ctx
}

// A run opened from a list, with what the same list says of its module.
export function runAmong(r, modules) {
  const m = modules?.find((x) => x.id === r.module_id)
  return runContext(r, m?.name, m?.source, m && lineageOf(m))
}

// State updater for a saved context: a save can land after the GM has switched to
// another module or run, and must not pull them back.
export const refreshed = (ctx) => (current) => (current?.id === ctx.id ? ctx : current)

// Whether play-state controls (status, kills, release, push) belong here: a run, or
// the no-sign-in builder (whose one local campaign is both).
export const isPlay = (ctx) => !ctx || ctx.kind !== 'module'

// 65f2k: someone else's module, shared with the caller. Anyone but its owner copies it to run it;
// shared to write, they can change its chapters, rooms and settings, and nothing else about it.
export const isGuest = (ctx) => Boolean(ctx?.access) && ctx.access !== 'owner'
export const isReadOnly = (ctx) => isGuest(ctx) && ctx.access !== 'write'

// r8kxw: a module with a "Licences and credits" page: open to everyone, a copy of one that was, or adapted from something (x7072).
export const hasLicences = (ctx) => ctx?.kind === 'module' && Boolean(ctx.open || ctx.credits?.length || ctx.adaptedFrom?.length)

// Resolve a URL key back to a context, or null when it names nothing the caller can
// open. 'game:<id>' is lets-roll's deep link: the caller's run linked to that game.
// Several runs can link to one game (oxgu.3.1); then it's null and the landing page
// asks which (ModuleList's gameId). 'local' is the no-sign-in builder's own, so it's null
// for someone signed in.
export async function resolveContext(key) {
  if (key === 'local' || isAnon()) return key === 'local' && isAnon() ? LOCAL_CAMPAIGN : null
  const [kind, ...rest] = key.split(':')
  const id = rest.join(':')
  try {
    if (kind === 'module') return moduleContext(await api.module(id))
    if (kind === 'run') {
      const r = await api.run(id)
      const m = await api.module(r.module_id).catch(() => null)
      return runContext(r, m?.name, m?.source, m && lineageOf(m))
    }
    if (kind === 'game') {
      const rs = (await api.runs()).filter((x) => String(x.lets_roll_game_id) === id)
      return rs.length === 1 ? resolveContext(`run:${rs[0].id}`) : null
    }
  } catch (e) {
    if (e?.status === 404) return null
    throw e
  }
  return null
}
