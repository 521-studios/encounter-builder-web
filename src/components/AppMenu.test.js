import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import AppMenu from './AppMenu.jsx'

afterEach(cleanup)

test('lists every 521 app with this one marked; Your account last where there is one', () => {
  const { rerender } = render(<AppMenu can={() => true} />)
  const rows = () => [...screen.getByTestId('app-menu').querySelectorAll('li a')].map((a) => [a.textContent, a.getAttribute('href')])
  assert.deepEqual(rows(), [
    ["Let's Roll", 'https://lets-roll.521studios.com'],
    ['✓Encounter Builder\u00a0(Alpha)', 'https://encounters.521studios.com'],
    ['Party Treasure\u00a0(Alpha)', 'https://party-treasure.521studios.com'],
    ['Monster Lab\u00a0(Alpha)', 'https://monsterlab.521studios.com'],
    ['Rules Reference\u00a0(Beta)', 'https://display.pfsrd2.521studios.com'],
  ])
  assert.match(screen.getByTestId('app-menu').querySelector('[aria-current=page]').textContent, /Encounter Builder/)
  rerender(<AppMenu can={() => true} accountURL="https://auth.test/account" />)
  assert.deepEqual(rows().at(-1), ['Your account', 'https://auth.test/account'])
  rerender(<AppMenu can={(app) => app === 'rules-reference'} accountURL="https://auth.test/account" />) // 04mpl.6
  assert.deepEqual(rows().map(([name]) => name), ['✓Encounter Builder\u00a0(Alpha)', 'Rules Reference\u00a0(Beta)', 'Your account'])
})

test('Escape and a click outside close it; Escape puts focus back on the name', () => {
  render(<AppMenu can={() => true} />)
  const menu = screen.getByTestId('app-menu')
  menu.open = true
  fireEvent.click(menu.querySelector('ul'))
  assert.equal(menu.open, true)
  fireEvent.keyDown(document, { key: 'Escape' })
  assert.equal(menu.open, false)
  assert.equal(document.activeElement, menu.querySelector('summary'))
  menu.open = true
  fireEvent.click(document.body)
  assert.equal(menu.open, false)
})
