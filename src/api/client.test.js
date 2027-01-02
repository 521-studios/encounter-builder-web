import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildHeaders, request, ApiError, bodyHash } from './client.js'

test('bodyHash returns the hex SHA-256 (known vectors)', async () => {
  assert.equal(await bodyHash(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  // "abc" — its digest contains a 0x01 byte, so this vector guards the
  // padStart(2,'0') leading-zero handling that real payloads depend on.
  assert.equal(await bodyHash('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

test('buildHeaders attaches the bearer as X-Access-Token', () => {
  const h = buildHeaders('tok-abc')
  assert.equal(h['X-Access-Token'], 'tok-abc')
  assert.equal(h['Authorization'], undefined, 'must not use Authorization (OAC strips it)')
})

test('buildHeaders omits the token header when there is no token', () => {
  assert.equal(buildHeaders(null)['X-Access-Token'], undefined)
  assert.equal(buildHeaders('')['X-Access-Token'], undefined)
})

test('buildHeaders sets Content-Type only for JSON bodies', () => {
  assert.equal(buildHeaders('t', { json: true })['Content-Type'], 'application/json')
  assert.equal(buildHeaders('t')['Content-Type'], undefined)
})

function fakeFetch(res) {
  const calls = []
  const impl = async (url, opts) => {
    calls.push({ url, opts })
    return res
  }
  impl.calls = calls
  return impl
}

test('request sends X-Access-Token from the token provider and parses JSON', async () => {
  const fetchImpl = fakeFetch({ ok: true, status: 200, text: async () => '{"sub":"42"}' })
  const out = await request('GET', '/api/app/me', {
    tokenProvider: async () => 'the-jwt',
    fetchImpl,
  })
  assert.deepEqual(out, { sub: '42' })
  assert.equal(fetchImpl.calls[0].opts.headers['X-Access-Token'], 'the-jwt')
  assert.equal(fetchImpl.calls[0].opts.method, 'GET')
})

test('request serializes a JSON body and sets Content-Type', async () => {
  const fetchImpl = fakeFetch({ ok: true, status: 200, text: async () => '{}' })
  await request('POST', '/api/app/campaigns/g1/encounters', {
    body: { name: 'Goblins' },
    tokenProvider: async () => 't',
    fetchImpl,
  })
  const opts = fetchImpl.calls[0].opts
  assert.equal(opts.body, JSON.stringify({ name: 'Goblins' }))
  assert.equal(opts.headers['Content-Type'], 'application/json')
  // OAC SigV4 needs the body hash on bodied requests, or the Function URL 403s.
  assert.equal(opts.headers['x-amz-content-sha256'], await bodyHash(JSON.stringify({ name: 'Goblins' })))
})

test('request omits x-amz-content-sha256 on bodiless requests (GET)', async () => {
  const fetchImpl = fakeFetch({ ok: true, status: 200, text: async () => '[]' })
  await request('GET', '/api/app/campaigns/g1/encounters', { tokenProvider: async () => 't', fetchImpl })
  assert.equal(fetchImpl.calls[0].opts.headers['x-amz-content-sha256'], undefined)
})

test('request throws ApiError with status + body on non-ok', async () => {
  const fetchImpl = fakeFetch({ ok: false, status: 403, text: async () => '{"error":"not the GM"}' })
  await assert.rejects(
    () => request('GET', '/api/app/campaigns/g1/encounters', { tokenProvider: async () => 't', fetchImpl }),
    (err) => {
      assert.ok(err instanceof ApiError)
      assert.equal(err.status, 403)
      assert.deepEqual(err.body, { error: 'not the GM' })
      return true
    },
  )
})

test('request returns a raw string when the body is not JSON', async () => {
  // e.g. a plain-text 5xx or a non-JSON error page.
  const fetchImpl = fakeFetch({ ok: true, status: 200, text: async () => 'plain text' })
  const out = await request('GET', '/api/app/healthz', { tokenProvider: async () => 't', fetchImpl })
  assert.equal(out, 'plain text')
})

test('request returns null on 204', async () => {
  const fetchImpl = fakeFetch({ ok: true, status: 204, text: async () => '' })
  assert.equal(await request('DELETE', '/api/app/campaigns/g1/encounters/e1', { tokenProvider: async () => 't', fetchImpl }), null)
})

test('a read refused for too many requests is asked again twice; a change, or a long wait, is not (woq45)', async () => {
  const run = async (method, answers, after) => {
    const waits = []
    let calls = 0
    const fetchImpl = async () => new Response('{"ok":1}', { status: answers[calls++], headers: after ? { 'Retry-After': after } : {} })
    const got = await request(method, '/x', { tokenProvider: async () => 't', fetchImpl, wait: async (ms) => waits.push(ms) }).catch((e) => e.status)
    return { got, calls, waits }
  }
  assert.deepEqual((await run('GET', [429, 200])).got, { ok: 1 })
  const never = await run('GET', [429, 429, 429, 200])
  assert.deepEqual([never.got, never.calls], [429, 3])
  assert.ok(never.waits[0] >= 400 && never.waits[0] < 800 && never.waits[1] >= 1200 && never.waits[1] < 2400, String(never.waits))
  assert.deepEqual((await run('GET', [429, 200], '3')).waits, [3000])
  for (const [method, after] of [['GET', '60'], ['PUT', undefined], ['POST', '1']]) assert.deepEqual([(await run(method, [429, 200], after)).calls], [1])
})
