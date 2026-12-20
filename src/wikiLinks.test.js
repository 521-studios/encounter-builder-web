import { test } from 'node:test'
import assert from 'node:assert/strict'
import { preprocessWikiLinks, wikiTargetId } from './wikiLinks.js'

const encounters = [
  { id: 9, name: 'A9. Walkway' },
  { id: 12, name: 'The Mushroom-Eyed People' },
]

test('preprocessWikiLinks rewrites a matching [[Name]] into a sentinel markdown link', () => {
  const out = preprocessWikiLinks('Go to [[A9. Walkway]] then talk.', encounters)
  assert.equal(out, 'Go to [A9. Walkway](#eb-encounter-9) then talk.')
})

test('preprocessWikiLinks is case-insensitive and trims', () => {
  assert.equal(preprocessWikiLinks('[[  the mushroom-eyed people  ]]', encounters), '[the mushroom-eyed people](#eb-encounter-12)')
})

test('preprocessWikiLinks leaves an unmatched link as plain text (brackets stripped)', () => {
  assert.equal(preprocessWikiLinks('See [[Nowhere Room]].', encounters), 'See Nowhere Room.')
})

test('preprocessWikiLinks handles multiple links + tolerates empty', () => {
  assert.equal(
    preprocessWikiLinks('[[A9. Walkway]] and [[The Mushroom-Eyed People]]', encounters),
    '[A9. Walkway](#eb-encounter-9) and [The Mushroom-Eyed People](#eb-encounter-12)',
  )
  assert.equal(preprocessWikiLinks('', encounters), '')
  assert.equal(preprocessWikiLinks('plain', []), 'plain')
})

test('wikiTargetId extracts the encounter id, and ignores other links', () => {
  assert.equal(wikiTargetId('#eb-encounter-9'), '9')
  assert.equal(wikiTargetId('https://example.com'), null)
  assert.equal(wikiTargetId('#other'), null)
  assert.equal(wikiTargetId(''), null)
})

// z8ve: module text uses Obsidian aliases and image embeds; neither may leak raw.
test('preprocessWikiLinks resolves [[Target|Alias]], marks action glyphs, reads note embeds as links', () => {
  assert.equal(
    preprocessWikiLinks('[[A9. Walkway|the walkway]] and [[Stonescales|STONESCALE SPIRITS]]', encounters),
    '[the walkway](#eb-encounter-9) and STONESCALE SPIRITS',
  )
  assert.equal(preprocessWikiLinks('**Hiss** ![[reaction-w.png|15]] **Trigger**', encounters), '**Hiss** [reaction] **Trigger**')
  assert.equal(preprocessWikiLinks('Strike ![[two-actions.png]]', encounters), 'Strike [two actions]')
  assert.equal(preprocessWikiLinks('![[action-1-w.png|15]] ![[free-action.png]] ![[3-actions.png]]', encounters), '[one action] [free action] [three actions]')
  assert.equal(preprocessWikiLinks('See ![[map-overview.jpg]] here', encounters), 'See  here') // other images drop
  // Only "action" glyphs map; a digit or word elsewhere in an image name doesn't count.
  assert.equal(preprocessWikiLinks('![[map-2.png]]|![[stone-wall.png]]|![[action-w.png|15]]|![[action-10.png]]', encounters), '||[one action]|[one action]')
  // Table-escaped pipe and heading targets still resolve to the room.
  assert.equal(preprocessWikiLinks('[[A9. Walkway\\|walk]] [[A9. Walkway#Treasure|loot]]', encounters), '[walk](#eb-encounter-9) [loot](#eb-encounter-9)')
  // A transcluded note (e.g. a creature) reads as its name, or a link when it's a room.
  assert.equal(preprocessWikiLinks('![[Web Lurker]] and ![[A9. Walkway]]', encounters), 'Web Lurker and [A9. Walkway](#eb-encounter-9)')
})

test('i8dn: a book-code prefix on the link still resolves the room, and only a code is stripped', () => {
  assert.equal(preprocessWikiLinks('Go to [[AV1-A9. Walkway]].', encounters), 'Go to [A9. Walkway](#eb-encounter-9).')
  assert.equal(preprocessWikiLinks('[[AV1-A9. Walkway|the walkway]]', encounters), '[the walkway](#eb-encounter-9)')
  assert.equal(preprocessWikiLinks('[[Half-A9. Walkway]]', encounters), 'Half-A9. Walkway') // no digits: not a code
  assert.equal(preprocessWikiLinks('[[AV1-Z9. Nowhere]]', encounters), 'Z9. Nowhere') // unresolved still reads as printed
})
