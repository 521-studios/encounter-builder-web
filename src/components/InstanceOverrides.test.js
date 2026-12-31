import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import InstanceOverrides from './InstanceOverrides.jsx'

afterEach(() => cleanup())

test('each edit persists at once (no Save) and keeps the other fields', () => {
  const calls = []
  render(<InstanceOverrides overrides={{ alignment: 'CE' }} onChange={(v) => calls.push(v)} />)
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'they/them' } })
  assert.deepEqual([calls.at(-1).pronouns, calls.at(-1).alignment], ['they/them', 'CE'])
})
