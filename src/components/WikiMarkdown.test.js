import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import WikiMarkdown from './WikiMarkdown.jsx'

afterEach(() => cleanup())

const encounters = [{ id: 9, name: 'A9. Walkway' }]

test('WikiMarkdown renders a resolved [[link]] as a clickable link that opens the encounter', () => {
  const opened = []
  render(
    <WikiMarkdown text="Cross to [[A9. Walkway]] now." encounters={encounters} onOpenEncounter={(id) => opened.push(id)} />,
  )
  const link = screen.getByRole('link', { name: 'A9. Walkway' })
  assert.ok(link)
  fireEvent.click(link)
  assert.deepEqual(opened, ['9']) // delegated click resolved the sentinel href
})

test('WikiMarkdown renders an unresolved [[link]] as plain text, not a link', () => {
  render(<WikiMarkdown text="See [[Nowhere]]." encounters={encounters} onOpenEncounter={() => {}} />)
  assert.equal(screen.queryByRole('link'), null)
  assert.match(screen.getByTestId('wiki-markdown').textContent, /See Nowhere\./)
})

test('WikiMarkdown does not hijack an ordinary markdown link', () => {
  const opened = []
  render(<WikiMarkdown text="[docs](https://example.com)" encounters={encounters} onOpenEncounter={(id) => opened.push(id)} />)
  const link = screen.getByRole('link', { name: 'docs' })
  const notPrevented = fireEvent.click(link) // false only if a handler called preventDefault
  assert.equal(opened.length, 0) // a normal link never triggers encounter navigation
  assert.equal(notPrevented, true) // default navigation left intact
})

test('cktmm: a line of text keeps the dash, number or mark it starts with', () => {
  for (const text of ['-', '+', '*', '- 2 to the DC', '-2 to the DC', '1987. The flood', '3) Run', '# of guards: 4', '> 5 HP', '---', '===', '***', '```', '    far in', 'One\n---', 'One\n=', 'One\n\n=', '= 5', 'One\n- two\n- three']) {
    const { container } = render(<WikiMarkdown block={false} text={text} encounters={[]} />)
    assert.equal(container.textContent.trim().replace(/\s+/g, ' '), text.trim().replace(/\s+/g, ' '))
    assert.equal(container.querySelector('ul, ol, h1, h2, hr, pre, code, blockquote'), null, text)
    cleanup()
  }
  const { container } = render(<WikiMarkdown block={false} text={'*Slow* and **sure**\n__then__ fast'} encounters={[]} />)
  assert.equal(container.querySelectorAll('em, strong, br').length, 4)
})

test('cktmm: a line of text keeps its blank lines, and adds none at its end', () => {
  for (const text of ['One.\n\nTwo.\n\n', 'One.\r\n\r\nTwo.', '\nOne.\n  \n\nTwo.']) {
    const { container } = render(<WikiMarkdown block={false} text={text} encounters={[]} />)
    assert.equal(container.querySelector('.Markdown').innerHTML.replace(/\s*<br>\s*/g, '|').replaceAll('&nbsp;', '_'), 'One.|_|Two.', JSON.stringify(text))
    cleanup()
  }
})

test('20xf6: in longer text a modifier keeps its sign, and every list stays as it was', () => {
  const rows = (text) => {
    cleanup()
    const { container } = render(<WikiMarkdown text={text} encounters={[]} />)
    assert.equal(container.querySelector('h1, h2'), null, text)
    return [...container.querySelectorAll('li')].map((li) => li.textContent.trim().replace(/\s+/g, ' '))
  }
  assert.deepEqual(rows('It waits.\n- 2 to the DC\n\nThen it rings.'), ['-2 to the DC'])
  assert.deepEqual(rows('- 2 to Stealth\r\n- 1 to AC'), ['-2 to Stealth', '-1 to AC'])
  assert.deepEqual(rows('+ 1 status bonus to saves\n+ 2 bonus'), ['+1 status bonus to saves', '+2 bonus'])
  assert.deepEqual(rows('- a rope\n- 2 to the DC\n---\nmore'), ['a rope', '-2 to the DC'])
  assert.deepEqual(rows('- Climb\n  - 2 to the DC\n- Loot'), ['Climb -2 to the DC', '-2 to the DC', 'Loot'])
  assert.deepEqual(rows('- 2 goblins\n  in the rafters\n- 2 to 4 orcs\n- 3 to guard the door\n- 1 bonus die\n- 3 penalty tokens'),
    ['2 goblins in the rafters', '2 to 4 orcs', '3 to guard the door', '1 bonus die', '3 penalty tokens'])
})
