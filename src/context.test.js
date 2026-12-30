import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { resolveContext, isPlay, refreshed } from './context.js'
import { setTokenProvider } from './api/token.js'

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const routes = {
  '/api/app/runs': [{ id: 'R1', module_id: 'M1', name: 'Tuesday group', lets_roll_game_id: '42', party_id: '42' }],
  '/api/app/runs/R1': { id: 'R1', module_id: 'M1', name: 'Tuesday group', lets_roll_game_id: '42', party_id: '42' },
  '/api/app/modules/M1': { id: 'M1', name: 'Extinction Curse', source: { name: 'Extinction Curse Player’s Guide' } },
}
function stub() {
  setTokenProvider(async () => 't')
  globalThis.fetch = async (url) => {
    const body = routes[url]
    return { ok: Boolean(body), status: body ? 200 : 404, text: async () => JSON.stringify(body ?? { error: 'not found' }) }
  }
}

test("lets-roll's ?campaign=<game> resolves to the run linked to that game", async () => {
  stub()
  const ctx = await resolveContext('game:42')
  assert.equal(ctx.id, 'run:R1')
  assert.equal(ctx.moduleId, 'M1')
  assert.equal(ctx.moduleName, 'Extinction Curse')
  assert.equal(ctx.moduleSource.name, 'Extinction Curse Player’s Guide') // zo82
  assert.equal(ctx.letsRollGameId, '42')
  assert.equal(isPlay(ctx), true)
})

test('unknown ids resolve to null (the landing page), a module is not play', async () => {
  stub()
  assert.equal(await resolveContext('game:7'), null)
  assert.equal(await resolveContext('run:nope'), null)
  const m = await resolveContext('module:M1')
  assert.equal(m.kind, 'module')
  assert.equal(isPlay(m), false)
})

test('a game linked to several runs resolves to null, so the landing page asks which', async () => {
  stub()
  const one = routes['/api/app/runs']
  routes['/api/app/runs'] = [...one, { id: 'R2', module_id: 'M1', name: 'Tuesday group', lets_roll_game_id: '42' }]
  try {
    assert.equal(await resolveContext('game:42'), null)
  } finally {
    routes['/api/app/runs'] = one
  }
})

test('refreshed: a late save updates its own context and never pulls the GM back (b5vd)', () => {
  const saved = { id: 'module:1', name: 'New' }
  const other = { id: 'module:2' }
  assert.equal(refreshed(saved)({ id: 'module:1', name: 'Old' }), saved)
  assert.equal(refreshed(saved)(other), other)
  assert.equal(refreshed(saved)(null), null)
})

test("the no-sign-in builder's address opens nothing for someone signed in", async () => {
  assert.equal(await resolveContext('local'), null)
})
