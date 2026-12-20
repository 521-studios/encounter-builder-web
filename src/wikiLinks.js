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
// marker. Only names with "action" in them count (any other image drops); the count
// must be its own token, so "map-2.png" or "action-10.png" never read as two/one+.
function glyph(stem) {
  const s = stem.toLowerCase()
  if (s.includes('reaction')) return '[reaction]'
  if (!s.includes('action')) return null
  const tok = (alts) => new RegExp(`(^|[^a-z0-9])(${alts})([^a-z0-9]|$)`).test(s)
  if (tok('free')) return '[free action]'
  if (tok('3|three|triple')) return '[three actions]'
  if (tok('2|two|double')) return '[two actions]'
  return '[one action]' // a plain "action" glyph, or 1/one/single
}
// ![[note]] (a transcluded note, e.g. a creature) reads as a wiki link; ![[x.png|15]]
// is an action glyph marker, or dropped for any other image (we don't host them).
function embed(raw) {
  const target = raw.split('|')[0].trim()
  if (!IMAGE.test(target)) return `[[${raw}]]`
  return glyph(target.replace(IMAGE, '')) || ''
}
const norm = (s) => (s || '').trim().toLowerCase()
// i8dn: published module links carry a book-code prefix ("AV1-A9. Walkway") that
// room names don't. Letters then digits then "-", so "Half-Orc Camp" keeps its name.
const BOOK_PREFIX = /^[a-z]{1,6}\d{1,3}-/i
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
      // Obsidian escapes the pipe as \| inside tables; [[Room#Heading]] targets Room.
      const [first, ...rest] = raw.split('|')
      const target = first.replace(/\\$/, '').split('#')[0].trim()
      // i8dn: the shown name reads as printed (no book code); an alias stays as written.
      const label = rest.join('|').trim() || first.replace(/\\$/, '').trim().replace(BOOK_PREFIX, '')
      const id = byName.get(norm(target)) || byName.get(norm(target.replace(BOOK_PREFIX, '')))
      return id ? `[${label}](${HREF_PREFIX}${id})` : label
    })
}

// The encounter id encoded in a wiki-link href, or null for any other link.
export function wikiTargetId(href) {
  if (!href || !href.startsWith(HREF_PREFIX)) return null
  const id = href.slice(HREF_PREFIX.length)
  return id || null
}
