import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import EncounterContent from './EncounterContent.jsx'
import { ResolutionTicks } from './Resolutions.jsx'

afterEach(() => cleanup())

// n4ol: a module tags rewards "Earned if"; a run shows them pending until ticked.
const content = [
  { id: 'r1', type: 'resolution', resolution: { name: 'Talked down' } },
  { id: 'x1', type: 'xp_award', xp_award: { amount: 50, reason: 'story' }, if_resolved: ['r1'] },
]
const mount = (props) =>
  render(
    <EncounterContent content={content} entryOf={() => null} released={false} siblings={[]} onOpenEncounter={() => {}}
      onSetItem={() => {}} onAdd={() => {}} onRemove={() => {}} onReorder={() => {}} {...props} />,
  )

test('module: reward rows get "Earned if" chips over the outcomes', () => {
  const sets = []
  mount({ play: false, onSetItem: (id, f) => sets.push([id, f]) })
  const group = screen.getByRole('group', { name: 'earned if' })
  assert.equal(group.querySelector('[aria-pressed="true"]').textContent, 'Talked down')
  fireEvent.click(group.querySelector('button'))
  assert.deepEqual(sets, [['x1', { if_resolved: [] }]])
})

test('run: a reward is pending until its outcome is ticked', () => {
  mount({ play: true })
  assert.match(screen.getByTestId('pending-reward').textContent, /earned if Talked down/)
  assert.equal(screen.queryByRole('group', { name: 'earned if' }), null)
  cleanup()
  mount({ play: true, ticked: ['r1'] })
  assert.equal(screen.queryByTestId('pending-reward'), null)
})

test('ticks: hidden without outcomes; ticking adds to the list', () => {
  const { container } = render(<ResolutionTicks enc={{ content: [] }} onChange={() => {}} />)
  assert.equal(container.textContent, '')
  cleanup()
  const ticks = []
  render(<ResolutionTicks enc={{ content }} onChange={(r) => ticks.push(r)} />)
  fireEvent.click(screen.getByRole('checkbox', { name: 'Talked down' }))
  assert.deepEqual(ticks, [['r1']])
})
