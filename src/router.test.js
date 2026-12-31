import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseLocation, locationFor, urlFor } from './router.js'

test('parseLocation: no campaign → campaign list (empty)', () => {
  assert.deepEqual(parseLocation(''), { campaignId: null, view: { kind: 'empty' } })
  assert.deepEqual(parseLocation('?foo=bar'), { campaignId: null, view: { kind: 'empty' } })
})

test('parseLocation: campaign only → selected campaign, empty main', () => {
  assert.deepEqual(parseLocation('?run=C1'), { campaignId: 'run:C1', view: { kind: 'empty' } })
})

test('parseLocation: encounter / chapter / settings views', () => {
  assert.deepEqual(parseLocation('?run=C1&encounter=E9'), {
    campaignId: 'run:C1',
    view: { kind: 'encounter', encounterId: 'E9' },
  })
  assert.deepEqual(parseLocation('?run=C1&chapter=H3'), {
    campaignId: 'run:C1',
    view: { kind: 'chapter', chapterId: 'H3' },
  })
  assert.deepEqual(parseLocation('?run=C1&view=settings'), {
    campaignId: 'run:C1',
    view: { kind: 'campaign' },
  })
})

test('parseLocation: encounter wins over chapter when both present (defensive)', () => {
  assert.deepEqual(parseLocation('?run=C1&encounter=E9&chapter=H3').view, {
    kind: 'encounter',
    encounterId: 'E9',
  })
})

test('parseLocation tolerates a leading location.search with "?"', () => {
  assert.equal(parseLocation('?run=C1').campaignId, 'run:C1')
})

test('locationFor: root when no campaign', () => {
  assert.equal(locationFor(null, { kind: 'empty' }), '')
  assert.equal(locationFor(undefined), '')
})

test('locationFor encodes each view kind', () => {
  assert.equal(locationFor('run:C1', { kind: 'empty' }), 'run=C1')
  assert.equal(locationFor('run:C1', { kind: 'encounter', enc: { id: 'E9' } }), 'run=C1&encounter=E9')
  assert.equal(locationFor('run:C1', { kind: 'chapter', chapter: { id: 'H3' } }), 'run=C1&chapter=H3')
  assert.equal(locationFor('run:C1', { kind: 'campaign' }), 'run=C1&view=settings')
})

test('locationFor falls back to campaign-only when the view id is missing', () => {
  assert.equal(locationFor('run:C1', { kind: 'encounter', enc: {} }), 'run=C1')
  assert.equal(locationFor('run:C1', { kind: 'chapter' }), 'run=C1')
})

test('urlFor builds the path+query (root or ?…)', () => {
  assert.equal(urlFor(null, { kind: 'empty' }), '/')
  assert.equal(urlFor('run:C1', { kind: 'encounter', enc: { id: 'E9' } }), '/?run=C1&encounter=E9')
})

test('round-trip: locationFor → parseLocation preserves the nav target', () => {
  const cases = [
    ['run:C1', { kind: 'empty' }, { kind: 'empty' }],
    ['run:C1', { kind: 'campaign' }, { kind: 'campaign' }],
    ['run:C1', { kind: 'encounter', enc: { id: 'E9' } }, { kind: 'encounter', encounterId: 'E9' }],
    ['run:C1', { kind: 'chapter', chapter: { id: 'H3' } }, { kind: 'chapter', chapterId: 'H3' }],
    ['run:C1', { kind: 'chapter', chapter: { id: 'H3' }, tab: 'map' }, { kind: 'chapter', chapterId: 'H3', tab: 'map' }],
    ['run:C1', { kind: 'chapter', chapter: { id: 'H3' }, tab: 'config' }, { kind: 'chapter', chapterId: 'H3' }],
  ]
  for (const [cid, view, expectedView] of cases) {
    const parsed = parseLocation('?' + locationFor(cid, view))
    assert.equal(parsed.campaignId, cid)
    assert.deepEqual(parsed.view, expectedView)
  }
})

test('ids are URL-encoded/decoded (uuids with reserved chars survive)', () => {
  const id = 'module:a b/c?d'
  const q = locationFor(id, { kind: 'empty' })
  assert.equal(parseLocation('?' + q).campaignId, id)
})

test('chapter tab: only summary/map go in the URL; unknown tab values are dropped', () => {
  assert.equal(locationFor('run:C1', { kind: 'chapter', chapter: { id: 'H3' }, tab: 'summary' }), 'run=C1&chapter=H3&tab=summary')
  assert.deepEqual(parseLocation('?run=C1&chapter=H3&tab=bogus').view, { kind: 'chapter', chapterId: 'H3' })
  assert.deepEqual(parseLocation('?run=C1&encounter=E9&tab=map').view, { kind: 'encounter', encounterId: 'E9' })
})

test('oxgu.2: modules, runs, lets-roll game links and the local campaign', () => {
  assert.equal(parseLocation('?module=M1&encounter=E9').campaignId, 'module:M1')
  assert.equal(locationFor('module:M1', { kind: 'campaign' }), 'module=M1&view=settings')
  // lets-roll's "open in Encounter Builder" link: resolved by the App to that game's run.
  assert.equal(parseLocation('?campaign=42').campaignId, 'game:42')
  assert.equal(locationFor('game:42'), 'campaign=42')
  assert.equal(parseLocation('?campaign=local').campaignId, 'local')
  assert.equal(locationFor('local', { kind: 'encounter', enc: { id: 'E' } }), 'campaign=local&encounter=E')
})

test('tpp4w.3: the problem reports page, with and without an open report', () => {
  const id = '019b6f0c2a7d00112233445566778899'
  assert.deepEqual(parseLocation('?view=reports'), { campaignId: null, view: { kind: 'reports', reportId: undefined } })
  assert.equal(urlFor(undefined, { kind: 'reports' }), '/?view=reports')
  assert.equal(urlFor(undefined, { kind: 'reports', reportId: id }), `/?view=reports&report=${id}`)
  assert.deepEqual(parseLocation(`?view=reports&report=${id}`).view, { kind: 'reports', reportId: id })
  assert.deepEqual(parseLocation('?run=C1&view=reports').view, { kind: 'empty' }) // a run has no such page
})
