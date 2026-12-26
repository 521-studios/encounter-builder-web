import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { renderHook, cleanup } from '@testing-library/react'
import { useOutsideChanges } from './useOutsideChanges.js'

afterEach(cleanup)

const item = (name, ...effects) => ({ base: { game_id: name }, modifications: effects })

test("only another version of the same item that the view didn't make counts as a change", () => {
  const { result, rerender } = renderHook(useOutsideChanges, { initialProps: item('pick') })
  const after = (ref) => {
    rerender(ref)
    assert.equal(result.current.latest.current, result.current.changes)
    return result.current.changes
  }
  assert.equal(after(item('pick')), 0, 'reads the same')
  assert.equal(after(result.current.own(item('pick', 'striking'))), 0, 'its own')
  assert.equal(after(item('pick')), 1, 'back as it was, from outside')
  assert.equal(after(item('axe')), 1, 'another item')
  assert.equal(after(item('axe', 'striking')), 2, 'and a change to that one')
})
