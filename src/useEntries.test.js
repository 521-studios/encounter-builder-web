import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { renderHook, waitFor, cleanup, act } from '@testing-library/react'
import { pfsrd2 } from './api/pfsrd2.js'
import { useEntries, AT_ONCE } from './useEntries.js'
import { useEncounterBudget } from './useEncounterBudget.js'

// 039w7. Every request waits for land(id).
const real = pfsrd2.entryFull
let asked, open
beforeEach(() => {
  asked = []
  open = new Map()
  pfsrd2.entryFull = (id) => new Promise((ok, no) => (asked.push(id), open.set(id, { ok: () => ok({ name: id }), no: () => no(new Error('down')) })))
})
afterEach(async () => {
  cleanup()
  while (open.size) await land(...open.keys())
  pfsrd2.entryFull = real
})
const land = (...ids) => act(async () => {
  for (const id of ids) {
    open.get(id).ok()
    open.delete(id)
  }
})
const ids = (p, n) => Array.from({ length: n }, (_, i) => `${p}${i}`)
const hook = async (list) => {
  const h = renderHook(({ list }) => useEntries(list), { initialProps: { list } })
  await act(async () => {}) // what it asks goes out after the render
  return h
}

test('039w7: so many requests at a time for the whole page, each entry once, and all of them arrive', async () => {
  assert.equal(AT_ONCE, 16)
  const a = await hook(ids('a', 40))
  assert.deepEqual(asked, ids('a', AT_ONCE))
  const b = await hook([...ids('a', 3), 'b0', 'b0'])
  while (open.size) {
    assert.ok(open.size <= AT_ONCE)
    await land([...open.keys()][0])
  }
  assert.deepEqual(asked.toSorted(), [...ids('a', 40), 'b0'].toSorted())
  assert.deepEqual([a.result.current.loading, b.result.current.loading], [false, false])
  assert.equal(a.result.current.entryOf('a39').name, 'a39')
  assert.equal(b.result.current.entryOf('a0').name, 'a0')
})

test('039w7: what was asked last goes first, and what nobody waits for any more isn’t asked', async () => {
  const module = await hook(ids('m', 40))
  const room = await hook(['m39', 'r0'])
  await land('m0', 'm1')
  assert.deepEqual(asked.slice(AT_ONCE), ['m39', 'r0'])
  module.unmount()
  await land('m39', 'r0', ...ids('m', AT_ONCE).slice(2))
  assert.equal(room.result.current.loading, false)
  assert.equal(asked.length, AT_ONCE + 2)
  const again = await hook(['m30'])
  await land('m30')
  assert.equal(again.result.current.entryOf('m30').name, 'm30')
})

test('039w7: a change while loading keeps what came, and asks only for the rest', async () => {
  const { result, rerender } = await hook(ids('c', 20))
  await land('c0', 'c1')
  rerender({ list: [...ids('c', 20), 'c20'] })
  while (open.size) await land(...open.keys())
  assert.deepEqual(asked.toSorted(), ids('c', 21).toSorted())
  assert.equal(result.current.loading, false)
  assert.equal(result.current.entryOf('c0').name, 'c0')
})

test('039w7: one that fails frees its place, and can be tried again', async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    const { result } = await hook(ids('d', AT_ONCE + 1))
    await act(async () => (open.get('d0').no(), open.delete('d0')))
    assert.equal(asked[AT_ONCE], `d${AT_ONCE}`)
    await land(...open.keys())
    assert.deepEqual([result.current.failedCount, result.current.loading], [1, false])
    await act(async () => result.current.onRetry())
    await land('d0')
    await waitFor(() => assert.equal(result.current.entryOf('d0').name, 'd0'))
    assert.equal(result.current.failedCount, 0)
  } finally {
    console.warn = warn
  }
})

test('039w7: a room’s own creatures go before its tables’, whether or not there are places free', async () => {
  const room = (p) => ({ content: [
    { id: 'm', type: 'monster', monster: { ref: { game_id: `${p}own` }, count: 1 } },
    { id: 't', type: 'table', table: { rows: ids(`${p}row`, 20).map((game_id, i) => ({ min: i, max: i, monster: { ref: { game_id }, count: 1 } })) } },
  ] })
  const draw = async (p) => {
    renderHook(({ enc }) => useEncounterBudget(enc, 5, 4), { initialProps: { enc: room(p) } })
    await act(async () => {})
  }
  await draw('e')
  assert.deepEqual(asked, ['eown', ...ids('erow', AT_ONCE - 1)])
  await draw('f')
  await land('eown', 'erow0')
  assert.deepEqual(asked.slice(AT_ONCE), ['fown', 'frow0'])
})
