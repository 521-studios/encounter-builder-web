import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monsterLab, labRefError } from './monsterlab.js'
import { setAnon } from './anon.js'

const ok = (body) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) })
const fake = (res) => {
  const impl = async (url, opts) => (impl.calls.push({ url, opts }), res)
  impl.calls = []
  return impl
}
const tok = async () => 'jwt'

test('search asks the Lab for your creatures with the token in X-Access-Token', async () => {
  const fetchImpl = fake(ok({ creatures: [{ id: 'c1', name: 'Drake' }], total: 1 }))
  const out = await monsterLab.search('dr', { scope: 'mine', levelMin: '2', levelMax: '' }, { tokenProvider: tok, fetchImpl })
  assert.deepEqual(out, [{ id: 'c1', name: 'Drake' }])
  const { url, opts } = fetchImpl.calls[0]
  assert.match(url, /\/api\/ml\/search\?q=dr&scope=mine&limit=50&level_min=2$/)
  assert.equal(opts.headers['X-Access-Token'], 'jwt')
  assert.equal(opts.headers.Authorization, undefined)
})

test('ref fetches the creature ContentRef by Lab id', async () => {
  const fetchImpl = fake(ok({ game_id: 'g1', version: '1.4' }))
  assert.deepEqual(await monsterLab.ref('a/b', { tokenProvider: tok, fetchImpl }), { game_id: 'g1', version: '1.4' })
  assert.match(fetchImpl.calls[0].url, /\/api\/ml\/creatures\/a%2Fb\/ref$/)
})

test('labRefError says rebuilding on 503 and no block on 409', () => {
  assert.match(labRefError({ status: 503 }, 'Drake'), /being rebuilt.*Try again/)
  assert.match(labRefError({ status: 409 }, 'Drake'), /no finished stat block/)
  assert.match(labRefError({ status: 500 }, 'Drake'), /Could not load Drake/)
})

test('signed out, community search and ref go without a token (a stale one would 401)', async () => {
  setAnon(true)
  try {
    const fetchImpl = fake(ok({ creatures: [], game_id: 'g1' }))
    await monsterLab.search('dr', { scope: 'community' }, { tokenProvider: tok, fetchImpl })
    await monsterLab.ref('c1', { tokenProvider: tok, fetchImpl })
    assert.deepEqual(fetchImpl.calls.map((c) => c.opts.headers['X-Access-Token']), [undefined, undefined])
  } finally {
    setAnon(false)
  }
})

test('replay posts the record, signed out too', async () => {
  const record = { name: 'Bog Thing', base: null, steps: [] }
  const fetchImpl = fake(ok({ replay: 'done', json: { name: 'Bog Thing' } }))
  assert.equal((await monsterLab.replay(record, { tokenProvider: tok, fetchImpl })).json.name, 'Bog Thing')
  setAnon(true)
  try {
    await monsterLab.replay(record, { tokenProvider: tok, fetchImpl })
  } finally {
    setAnon(false)
  }
  for (const { url, opts } of fetchImpl.calls) {
    assert.match(url, /\/api\/ml\/replay$/)
    assert.equal(opts.method, 'POST')
    assert.deepEqual(JSON.parse(opts.body), record)
  }
  assert.deepEqual(fetchImpl.calls.map((c) => c.opts.headers['X-Access-Token']), ['jwt', undefined])
})
