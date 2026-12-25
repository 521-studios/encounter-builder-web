import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { PoolHeaderEditor } from './ContentEditors.jsx'

afterEach(cleanup)

test('PoolHeaderEditor: "Found by" labels the gate, whose skill and DC each keep the other', () => {
  const sets = []
  render(<PoolHeaderEditor pool={{ name: 'the altar', gate: { skill: 'Perception', dc: 18 } }} onChange={(p) => sets.push(p)} onRemove={() => {}} />)
  assert.match(document.querySelector('.pool-gate').textContent, /^Found by/)
  fireEvent.change(screen.getByLabelText('pool gate DC'), { target: { value: '20' } })
  assert.deepEqual(sets.at(-1).gate, { skill: 'Perception', dc: 20 })
})
