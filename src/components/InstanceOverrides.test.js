import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import InstanceOverrides from './InstanceOverrides.jsx'

afterEach(() => cleanup())

test('each edit persists at once (no Save) and tweaks add, edit and remove', () => {
  const calls = []
  const onChange = (v) => calls.push(v)
  const { rerender } = render(<InstanceOverrides overrides={null} onChange={onChange} />)
  fireEvent.change(screen.getByLabelText('pronouns'), { target: { value: 'they/them' } })
  assert.equal(calls.at(-1).pronouns, 'they/them')
  fireEvent.click(screen.getByText('+ tweak'))
  assert.deepEqual(calls.at(-1).tweaks, [{ stat: '', delta: '' }])

  const ov = { pronouns: '', alignment: '', initiative: '', tweaks: [{ stat: 'Stealth', delta: 1 }, { stat: 'Swim', delta: 2 }] }
  rerender(<InstanceOverrides overrides={ov} unmatched={[1]} onChange={onChange} />)
  fireEvent.change(screen.getAllByLabelText('tweak amount')[0], { target: { value: '3' } })
  assert.deepEqual(calls.at(-1).tweaks[0], { stat: 'Stealth', delta: 3 })
  // a stat the creature lacks is shown, not refused
  assert.equal(screen.getAllByText(/not on this creature/).length, 1)
  const orig = window.confirm
  window.confirm = () => true
  try {
    fireEvent.click(screen.getAllByLabelText('Remove tweak')[0])
  } finally {
    window.confirm = orig
  }
  assert.deepEqual(calls.at(-1).tweaks, [{ stat: 'Swim', delta: 2 }])
})
