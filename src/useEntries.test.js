import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { renderHook, waitFor, cleanup, act } from '@testing-library/react'
import { pfsrd2 } from './api/pfsrd2.js'
import { useEntries } from './useEntries.js'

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
const hook = (list) => renderHook(({ list }) => useEntries(list), { initialProps: { list } })

test('039w7: eight requests at a time for the whole page, each entry once, and all of them arrive', async () => {
  const a = hook(ids('a', 20))
  const b = hook([...ids('a', 3), 'b0', 'b0'])
  assert.deepEqual(asked, ids('a', 8))
  while (open.size) {
    assert.ok(open.size <= 8)
    await land([...open.keys()][0])
  }
  assert.deepEqual(asked.toSorted(), [...ids('a', 20), 'b0'].toSorted())
  assert.deepEqual([a.result.current.loading, b.result.current.loading], [false, false])
  assert.equal(a.result.current.entryOf('a19').name, 'a19')
  assert.equal(b.result.current.entryOf('a0').name, 'a0')
})

test('039w7: what was asked last goes first, and what nobody waits for any more isn’t asked', async () => {
  const module = hook(ids('m', 20))
  const room = hook(['m19', 'r0'])
  await land('m0', 'm1')
  assert.deepEqual(asked.slice(8), ['m19', 'r0'])
  module.unmount()
  await land('m19', 'r0', ...ids('m', 8).slice(2))
  assert.equal(room.result.current.loading, false)
  assert.equal(asked.length, 10)
  const again = hook(['m15'])
  await land('m15')
  assert.equal(again.result.current.entryOf('m15').name, 'm15')
})

test('039w7: a change while loading keeps what came, and asks only for the rest', async () => {
  const { result, rerender } = hook(ids('c', 10))
  await land('c0', 'c1')
  rerender({ list: [...ids('c', 10), 'c10'] })
  while (open.size) await land(...open.keys())
  assert.deepEqual(asked.toSorted(), ids('c', 11).toSorted())
  assert.equal(result.current.loading, false)
  assert.equal(result.current.entryOf('c0').name, 'c0')
})

test('039w7: one that fails frees its place, and can be tried again', async () => {
  const warn = console.warn
  console.warn = () => {}
  try {
    const { result } = hook(ids('d', 9))
    await act(async () => (open.get('d0').no(), open.delete('d0')))
    assert.equal(asked[8], 'd8')
    await land(...open.keys())
    assert.deepEqual([result.current.failedCount, result.current.loading], [1, false])
    act(() => result.current.onRetry())
    await land('d0')
    await waitFor(() => assert.equal(result.current.entryOf('d0').name, 'd0'))
    assert.equal(result.current.failedCount, 0)
  } finally {
    console.warn = warn
  }
})
