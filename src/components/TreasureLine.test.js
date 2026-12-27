import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import TreasureLine from './TreasureLine.jsx'

afterEach(() => cleanup())

const custom = { ref: { json: { name: 'shortsword', custom: true, price_cp: 900 } }, qty: 1 }
const creatures = [{ key: 'm1:1', label: 'Mitflit #1' }, { key: 'm1:2', label: 'Mitflit #2' }]

test('TreasureLine: the from select names the carrying creature (77l2)', () => {
  let last
  render(<TreasureLine treasure={custom} creatures={creatures} onChange={(t) => (last = t)} onRemove={() => {}} />)
  const from = screen.getByLabelText('from')
  assert.deepEqual([...from.options].map((o) => o.textContent), ['from: —', 'from: Mitflit #1', 'from: Mitflit #2'])
  fireEvent.change(from, { target: { value: 'm1:2' } })
  assert.equal(last.from_creature, 'm1:2')
  fireEvent.change(from, { target: { value: '' } })
  assert.equal(last.from_creature, undefined)
})

test('TreasureLine: a removed source creature is flagged', () => {
  render(<TreasureLine treasure={{ ...custom, from_creature: 'm1:3' }} creatures={creatures} onChange={() => {}} onRemove={() => {}} />)
  assert.match(screen.getByTestId('from-dangling').textContent, /source creature removed/)
  assert.equal(screen.getByLabelText('from').value, 'm1:3')
})

test('TreasureLine: no from select in a room without monsters', () => {
  render(<TreasureLine treasure={custom} creatures={[]} onChange={() => {}} onRemove={() => {}} />)
  assert.equal(screen.queryByLabelText('from'), null)
})

test('TreasureLine: qty and sale class have visible labels and plain options (zvo4)', () => {
  let last
  render(<TreasureLine treasure={{ ...custom, sale_class: 'normal' }} creatures={[]} onChange={(t) => (last = t)} onRemove={() => {}} />)
  const sells = screen.getByLabelText('Sells at')
  assert.deepEqual([...sells.options].map((o) => [o.value, o.textContent]), [['normal', 'half (item)'], ['pure_treasure', 'full value (gem, art, coin)']])
  fireEvent.change(sells, { target: { value: 'pure_treasure' } })
  assert.equal(last.sale_class, 'pure_treasure')
  fireEvent.change(screen.getByLabelText('Qty'), { target: { value: '3' } })
  assert.equal(last.qty, 3)
})

test('TreasureLine: a released line says which check result it went at (x9ny)', () => {
  const t = { ...custom, qty: 2, value_tiers: { success: 4000, failure: 1234 }, value_degree: 'failure' }
  render(<TreasureLine treasure={t} creatures={[]} disabled onChange={() => {}} />)
  assert.equal(screen.getByTestId('picked-result').textContent, 'Check result: failure, 12.34 gp each')
  cleanup()
  render(<TreasureLine treasure={{ ...t, value_degree: 'crit_success' }} creatures={[]} disabled onChange={() => {}} />) // tier unset: not used
  assert.equal(screen.queryByTestId('picked-result'), null)
})
