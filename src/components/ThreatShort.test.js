import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, cleanup } from '@testing-library/react'
import ThreatShort from './ThreatShort.jsx'

afterEach(() => cleanup())

test('3qik: a minimum band shows "Low+" and reads "Low or higher"', () => {
  const { container } = render(<ThreatShort band={{ threat: 'low', threatMin: true }} />)
  assert.equal(container.querySelector('[aria-hidden]').textContent, 'Low+')
  assert.equal(container.querySelector('.sr-only').textContent, 'Low or higher')
  cleanup()
  assert.equal(render(<ThreatShort band={{ threat: 'low' }} />).container.textContent, 'Low')
  cleanup()
  assert.equal(render(<ThreatShort band={{ threat: 'trivial', threatUnknown: true }} />).container.textContent, 'Threat unknown')
})
