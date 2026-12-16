// w08f: module wiki-links. GM markdown carries [[Room Name]] / [[Quest Entity]]
// references (as in the published modules). This resolves each to an encounter by
// name and rewrites it into a normal markdown link with a sentinel fragment href,
// so the existing Markdown renderer draws it as an <a> the UI can intercept. A
// reference that matches no encounter is left as plain text (brackets stripped) —
// graceful, never a broken link. No data change: [[...]] is text the GM already types.

const WIKI = /\[\[([^\][]+)\]\]/g
const EMBED = /!\[\[([^\][]+)\]\]/g
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/i
// z8ve: PF2 action glyphs are rules text (the action cost), so they become a plain
// marker; checked in this order so "reaction"/"free" win over a digit in the name.
const GLYPHS = [
  [/reaction/i, '[reaction]'],
  [/free/i, '[free action]'],
  [/3|three|triple/i, '[three actions]'],
  [/2|two|double/i, '[two actions]'],
  [/1|one|single/i, '[one action]'],
]
// ![[note]] (a transcluded note, e.g. a creature) reads as a wiki link; ![[x.png|15]]
// is an action glyph marker, or dropped for any other image (we don't host them).
function embed(raw) {
  const target = raw.split('|')[0].trim()
  if (!IMAGE.test(target)) return `[[${raw}]]`
  const stem = target.replace(IMAGE, '')
  return GLYPHS.find(([re]) => re.test(stem))?.[1] || ''
}
const norm = (s) => (s || '').trim().toLowerCase()
const HREF_PREFIX = '#eb-encounter-'

// Rewrite [[Name]] → [Name](#eb-encounter-<id>) when Name matches an encounter
// (case-insensitive, trimmed); otherwise → plain Name. Returns markdown text.
export function preprocessWikiLinks(text, encounters) {
  if (!text) return text || ''
  const byName = new Map()
  for (const e of encounters || []) if (e && e.name) byName.set(norm(e.name), String(e.id))
  return text
    .replace(EMBED, (_, raw) => embed(raw))
    .replace(WIKI, (_, raw) => {
      // z8ve: Obsidian alias [[Target|Shown text]] resolves Target, shows the alias.
      const [target, alias] = raw.split('|').map((x) => x.trim())
      const label = alias || target
      const id = byName.get(norm(target))
      return id ? `[${label}](${HREF_PREFIX}${id})` : label
    })
}

// The encounter id encoded in a wiki-link href, or null for any other link.
export function wikiTargetId(href) {
  if (!href || !href.startsWith(HREF_PREFIX)) return null
  const id = href.slice(HREF_PREFIX.length)
  return id || null
}
