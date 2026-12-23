import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { WithReadingPanel } from './readingPanel.jsx'
import CreatureCard from './components/CreatureCard.jsx'

// 6i52 part 2: wide, the open stat block reads in the panel beside the encounter, one
// at a time; narrower, cards expand inline as before.
const realMatch = window.matchMedia
afterEach(() => {
  cleanup()
  window.matchMedia = realMatch
})
// Keeps its listeners, so a test can cross the breakpoint with flip().
let mq
const media = (matches) => {
  mq = { matches, cbs: new Set(), addEventListener(_, cb) { this.cbs.add(cb) }, removeEventListener(_, cb) { this.cbs.delete(cb) } }
  window.matchMedia = () => mq
}
const flip = (matches) => act(() => { mq.matches = matches; mq.cbs.forEach((cb) => cb()) })
const card = (name, extra = {}) =>
  createElement(CreatureCard, { entity: { count: 1 }, bookName: name, label: 'monster', onChange() {}, onRemove() {}, statView: createElement('p', null, `${name} block`), ...extra })
const two = () => render(createElement(WithReadingPanel, null, card('Kobold Scout'), card('Boiling Fountains')))

test('wide: a picked block reads in the panel; picking another replaces it; picking it again closes it', () => {
  media(true)
  two()
  const panel = screen.getByTestId('reading-panel')
  assert.match(panel.textContent, /Pick a creature/)
  fireEvent.click(screen.getByRole('button', { name: 'show stat block for Kobold Scout' }))
  assert.equal(panel.querySelector('.reading-target').textContent, 'Kobold Scout block')
  assert.ok(screen.getByRole('button', { name: 'hide stat block for Kobold Scout' }).closest('.creature-card.reading'))
  fireEvent.click(screen.getByRole('button', { name: 'show stat block for Boiling Fountains' }))
  assert.equal(panel.querySelector('.reading-target').textContent, 'Boiling Fountains block')
  assert.ok(screen.getByRole('button', { name: 'show stat block for Kobold Scout' })) // closed
  fireEvent.click(screen.getByRole('button', { name: 'hide stat block for Boiling Fountains' }))
  assert.equal(panel.querySelector('.reading-target').textContent, '')
})

test('narrow: no panel; blocks expand inline, several at once', () => {
  media(false)
  two()
  assert.equal(screen.queryByTestId('reading-panel'), null)
  fireEvent.click(screen.getByRole('button', { name: 'show stat block for Kobold Scout' }))
  fireEvent.click(screen.getByRole('button', { name: 'show stat block for Boiling Fountains' }))
  assert.ok(screen.getByText('Kobold Scout block').closest('.creature-card'))
  assert.ok(screen.getByText('Boiling Fountains block').closest('.creature-card'))
})

test('wide: a just-written custom block (startOpen) opens in the panel', () => {
  media(true)
  render(createElement(WithReadingPanel, null, card('My Ooze', { startOpen: true })))
  assert.equal(screen.getByTestId('reading-panel').querySelector('.reading-target').textContent, 'My Ooze block')
})

test('wide to narrow: the panel goes and the open card collapses; back to wide, nothing is open', () => {
  media(true)
  two()
  fireEvent.click(screen.getByRole('button', { name: 'show stat block for Kobold Scout' }))
  flip(false)
  assert.equal(screen.queryByTestId('reading-panel'), null)
  assert.equal(screen.queryByText('Kobold Scout block'), null)
  assert.ok(screen.getByRole('button', { name: 'show stat block for Kobold Scout' }))
  flip(true)
  assert.equal(screen.getByTestId('reading-panel').querySelector('.reading-target').textContent, '')
})
