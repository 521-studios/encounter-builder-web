import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import ItemAbilities from './ItemAbilities.jsx'

afterEach(() => cleanup())

const wand = {
  name: 'Magic Wand (See Invisibility)',
  stat_block: {
    statistics: {
      abilities: [
        { subtype: 'activation', name: 'Activate', activation_types: [{ value: 'cast a spell' }], frequency: 'once per day, plus overcharge', effect: 'You cast *see invisibility*.' },
        { subtype: 'ability', name: 'Not an activation' },
      ],
    },
  },
}
const potion = {
  name: 'Healing Potion (Lesser)',
  stat_block: { statistics: { abilities: [{ subtype: 'activation', name: 'Activate', action_type: { name: 'One Action' }, traits: [{ name: 'manipulate' }], effect: 'You regain HP.' }] } },
}

test('2jz3: shows each carried item’s activations; a composed item uses ref.json, a catalog one is fetched', async () => {
  const fetched = []
  const api = { entryFull: async (id) => (fetched.push(id), potion) }
  const loadout = [
    { _key: 'a', ref: { base: { game_id: 'wand' }, json: wand } },
    { _key: 'b', ref: { game_id: 'potion' } },
    { _key: 'c', ref: { game_id: '' } }, // an unpicked row
  ]
  render(<ItemAbilities loadout={loadout} api={api} />)
  await waitFor(() => assert.equal(screen.getAllByTestId('item-ability').length, 2, 'both items’ rows'))
  const rows = screen.getAllByTestId('item-ability')
  assert.deepEqual(fetched, ['potion'])
  assert.match(rows[0].textContent, /Magic Wand \(See Invisibility\) Activate cast a spell; Frequency once per day, plus overcharge; Effect You cast see invisibility\./)
  assert.match(rows[1].textContent, /Healing Potion \(Lesser\) Activate ◆ \(manipulate\); Effect You regain HP\./)
})

test('an activation with a time and types shows both, as the item card does', () => {
  const orb = { name: 'Orb', stat_block: { statistics: { abilities: [{ subtype: 'activation', name: 'Activate', activation_time: '1 minute', activation_types: [{ value: 'envision' }, { value: 'interact' }], effect: 'It glows.' }] } } }
  render(<ItemAbilities loadout={[{ ref: { base: { game_id: 'orb' }, json: orb } }]} api={{}} />)
  assert.equal(screen.getByTestId('item-ability').textContent.trim(), 'Orb Activate 1 minute, envision, interact; Effect It glows.')
})

test('2jz3: an activation with no Effect shows the picked grade, else every grade, else the description', async () => {
  const { itemEffect } = await import('./ItemAbilities.jsx')
  const potion = {
    stat_block: {
      text: 'A vial of red liquid.',
      variants: [
        { name: 'Healing Potion (Minor)', text: 'The potion restores 1d8 Hit Points.' },
        { name: 'Healing Potion (Lesser)', text: 'The potion restores 2d8+5 Hit Points.' },
      ],
    },
  }
  assert.equal(itemEffect(potion, 'Healing Potion (Lesser)'), 'The potion restores 2d8+5 Hit Points.')
  assert.equal(itemEffect(potion, ''), 'Minor: The potion restores 1d8 Hit Points. Lesser: The potion restores 2d8+5 Hit Points.')
  assert.equal(itemEffect({ stat_block: { text: 'It glows.' } }), 'It glows.')
})

test('2jz3: nothing shows when no carried item can be activated', () => {
  const { container } = render(<ItemAbilities loadout={[{ ref: { json: { name: 'Club', stat_block: {} }, base: { game_id: 'club' } } }]} api={{ entryFull: async () => ({}) }} />)
  assert.equal(container.textContent, '')
})
