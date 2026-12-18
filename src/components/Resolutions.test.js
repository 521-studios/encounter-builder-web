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
  fireEvent.click(screen.getByRole('button', { name: 'Fought' })) // built in, first
  assert.deepEqual(sets, [['x1', { if_resolved: ['r1', 'fought'] }]])
})

test('run: a reward is pending until its outcome is ticked', () => {
  mount({ play: true })
  assert.match(screen.getByTestId('pending-reward').textContent, /earned if Talked down/)
  assert.equal(screen.queryByRole('group', { name: 'earned if' }), null)
  cleanup()
  mount({ play: true, ticked: ['r1'] })
  assert.equal(screen.queryByTestId('pending-reward'), null)
})

test('run: the outcome rows themselves are gone (they are ticked under "How it ended")', () => {
  const { container } = mount({ play: true })
  assert.equal(container.querySelector('[data-type="resolution"]'), null)
  assert.equal(screen.queryByRole('button', { name: 'Resolution', hidden: true }), null) // nor offered to add
  cleanup()
  const m = mount({ play: false })
  assert.ok(m.container.querySelector('[data-type="resolution"]'))
  assert.ok(screen.getByRole('button', { name: 'Resolution', hidden: true }))
})

test('ticks: hidden without outcomes; ticking adds to the list', () => {
  const { container } = render(<ResolutionTicks enc={{ content: [] }} onChange={() => {}} />)
  assert.equal(container.textContent, '')
  cleanup()
  const ticks = []
  render(<ResolutionTicks enc={{ content }} xp={40} totalXp={40} onChange={(r) => ticks.push(r)} />)
  assert.equal(screen.getByRole('checkbox', { name: 'Fought' }).checked, true) // the default
  assert.equal(screen.getByTestId('resolution-state').textContent, 'Fought: 40 XP.')
  fireEvent.click(screen.getByRole('checkbox', { name: 'Talked down' }))
  assert.deepEqual(ticks, [['fought', 'r1']])
})

test('ticks: a replacing outcome shows its note and says what it earns instead', () => {
  const c = [{ id: 'r1', type: 'resolution', resolution: { name: 'Talked down', note: 'Diplomacy DC 16', replaces_combat_xp: true } }]
  render(<ResolutionTicks enc={{ content: c, resolutions: ['r1'] }} xp={40} totalXp={50} onChange={() => {}} />)
  assert.match(screen.getByRole('checkbox', { name: /Talked down: Diplomacy DC 16/ }).closest('label').textContent, /DC 16/)
  assert.equal(screen.getByRole('checkbox', { name: 'Fought' }).checked, false)
  assert.equal(screen.getByTestId('resolution-state').textContent, 'Talked down: 50 XP instead of the fight’s 40.')
})
