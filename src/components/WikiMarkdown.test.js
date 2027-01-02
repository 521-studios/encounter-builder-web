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

test('20xf6: in longer text a modifier keeps its sign, and a list stays a list', () => {
  const drawn = (text) => {
    cleanup()
    const { container } = render(<WikiMarkdown text={text} encounters={[]} />)
    return [container.querySelectorAll('li').length, container.textContent.trim().replace(/\s+/g, ' ')]
  }
  assert.deepEqual(drawn('It waits.\n- 2 to the DC\n\nThen it rings.'), [0, 'It waits. -2 to the DC Then it rings.'])
  assert.deepEqual(drawn('- 2 to Stealth\r\n- 1 to AC'), [0, '-2 to Stealth -1 to AC'])
  assert.deepEqual(drawn('+ 1 status bonus to saves'), [0, '+1 status bonus to saves'])
  for (const list of ['- 2 goblins\n  hiding in the rafters\n- 3 orcs', '- 2 to 4 goblins\n- 1 item', '1. Room\n   - 2 goblins', '- 2 goblins\n---\nmore']) {
    const before = drawn(list)
    assert.ok(before[0] > 0, list)
    assert.ok(!/[-+\\]/.test(before[1]), before[1])
  }
  assert.deepEqual(drawn('```\n- 2 to the DC\n```'), [0, '-2 to the DC'])
})
