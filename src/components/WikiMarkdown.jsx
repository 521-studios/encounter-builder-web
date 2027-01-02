import { Markdown } from '@521studios/pfsrd2-display'
import { preprocessWikiLinks, wikiTargetId } from '../wikiLinks.js'

// In a line of text, what would start a list, heading, quote, rule or code block is just
// what was typed: "- 2 to the DC", "1987. The flood", or "-" for nothing (cktmm).
const plainStarts = (text) =>
  text
    .trim()
    .replace(/^[ \t]+/gm, '')
    .replace(/\n(?:\r?\n)+/g, '\n\u00a0\n') // a blank line stays one
    .replace(/^(?=[-+*=](?:\s|$)|#{1,6}(?:\s|$)|>|([-=*_])(?:[ \t]*\1)+[ \t]*$|```|~~~)/gm, '\\')
    .replace(/^(\d+)(?=[.)](?:\s|$))/gm, '$1\\')

// "- 2 to the DC" is a modifier, not a list row: closed up, "-2" starts no list (20xf6).
// "- 2 goblins" and "- 2 to 4 goblins" stay rows.
const modifiers = (text) =>
  text.replace(/^([ \t]*[-+])[ \t]+(?=\d+[ \t]+(?:(?:circumstance|item|status|untyped)[ \t]+)?(?:bonus|penalty|to(?![ \t]+\d))\b)/gm, '$1')

// Renders GM markdown with [[wiki-links]] resolved to clickable encounter links
// (w08f). Wraps the shared Markdown renderer and intercepts clicks on the resolved
// links via delegation, so no custom markdown renderer is needed. Falls back to a
// plain Markdown render when there's nothing to link against. block={false} is for a
// line of text inside a sentence, a label or a list row.
export default function WikiMarkdown({ text, encounters, onOpenEncounter, block = true }) {
  const linked = preprocessWikiLinks(text, encounters)
  const processed = block ? modifiers(linked) : plainStarts(linked)
  const onClick = (e) => {
    const a = e.target.closest && e.target.closest('a')
    if (!a) return
    const id = wikiTargetId(a.getAttribute('href'))
    if (id && onOpenEncounter) {
      e.preventDefault()
      onOpenEncounter(id)
    }
  }
  const Tag = block ? 'div' : 'span'
  return (
    <Tag className="wiki-markdown" data-testid="wiki-markdown" onClick={onClick}>
      <Markdown block={block} text={processed} />
    </Tag>
  )
}
