import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contentRefs, creditLine, gatherLicences } from './licences.js'

const orc = (book, extra = []) => ({ name: 'ORC Notice', license: 'Open RPG Creative license', text: 'This product is…', sections: [
  { name: 'Attribution', text: 'This product is based on the following Licensed Material:', sections: [{ name: book, text: `***Pathfinder ${book}*** © 2024 Paizo Inc.` }] },
  { name: 'Attributing us', text: 'If you use…', sections: [{ name: 'Pathfinder Open Reference', text: '© 2023 Masterwork Tools LLC.' }] },
  { name: 'Reserved Material', text: 'Reserved Material elements in this product include, but may not be limited to: [none]' },
  { name: 'Expressly Designated Licensed Material', text: 'The following elements are owned by the Licensor…: [None].' },
  ...extra,
] })
const ogl = (...books) => ({ name: 'OPEN GAME LICENSE Version 1.0a', license: 'OPEN GAME LICENSE Version 1.0a', text: 'THE WHOLE TEXT', sections: books.map((b) => ({ name: b, text: `**${b}** © 2019, Paizo Inc.` })) })

test('r8kxw: every entry a room names is found, with what it carries itself', () => {
  const { entries, own } = contentRefs([{ id: 'r', content: [
    { type: 'monster', monster: { ref: { entry_id: 'orc', game_id: 'g' }, loadout: [{ ref: { game_id: 'axe' } }] } },
    { type: 'treasure', treasure: { ref: { base: { entry_id: 'pick' }, modifications: [{ effect_entry_id: 'striking', effect_game_id: 's', effect_name: 'Striking' }, { template_game_id: 'elite', template_name: 'Elite' }, { instance_overrides: {} }], json: { name: '+1 Pick', license: ogl('Core Rulebook') } } } },
    { type: 'treasure', treasure: { ref: { game_id: '' } } },
    { type: 'table', table: { rows: [{ monster: { ref: { game_id: 'rat' } } }, { treasure: { ref: { json: { name: 'Peridot', value_cp: 5 } } } }] } },
  ] }])
  assert.deepEqual([...entries], [['orc', ''], ['axe', ''], ['pick', '+1 Pick'], ['striking', 'Striking'], ['elite', 'Elite'], ['rat', '']])
  assert.deepEqual(own.map((o) => [o.name, Boolean(o.license), o.base]), [['+1 Pick', true, true], ['Peridot', false, false]])
})

test('r8kxw: ORC credits once each, with Pathfinder Open Reference; OGL piece by piece, its text once', () => {
  const mixed = { ...orc('Monster Core'), sections: [...orc('Monster Core').sections, ogl('Bestiary'), { name: 'What is under which licence', text: '', sections: [{ name: 'Under the ORC License', text: 'Ghoul' }] }] }
  const r = gatherLicences([
    { name: 'Orc', license: orc('Monster Core') },
    { name: 'Hag', license: orc('Monster Core', [{ name: 'Bestiary 2', text: '**Bestiary 2** © 2020' }]) },
    { name: 'Rat', license: ogl('Bestiary', 'Core Rulebook') },
    { name: 'Mix', license: mixed },
    { name: 'Odd', license: null },
  ])
  assert.deepEqual(r.orc, ['***Pathfinder Monster Core*** © 2024 Paizo Inc.', 'Pathfinder Open Reference © 2023 Masterwork Tools LLC.'])
  assert.deepEqual(r.older, ['**Bestiary 2** © 2020'])
  assert.deepEqual(r.ogl.pieces, [{ name: 'Rat', lines: ['**Bestiary** © 2019, Paizo Inc.', '**Core Rulebook** © 2019, Paizo Inc.'] }, { name: 'Mix', lines: ['**Bestiary** © 2019, Paizo Inc.', 'Under the ORC License: Ghoul'] }])
  assert.equal(r.ogl.text, 'THE WHOLE TEXT')
  assert.deepEqual(r.none, ['Odd'])
})

test('r8kxw: an OGL entry with the ORC parts in it: its ORC books are credited there, and no heading reads as a book', () => {
  const r = gatherLicences([{ name: 'Dezullon', license: { ...ogl('Bestiary'), sections: [...ogl('Bestiary').sections, ...orc('Monster Core').sections] } }])
  assert.deepEqual(r.orc, ['***Pathfinder Monster Core*** © 2024 Paizo Inc.', 'Pathfinder Open Reference © 2023 Masterwork Tools LLC.'])
  assert.deepEqual(r.ogl.pieces, [{ name: 'Dezullon', lines: ['**Bestiary** © 2019, Paizo Inc.'] }])
})

test('r8kxw: the credit line, with and without a publisher', () => {
  assert.equal(creditLine({ year: 2027, holder: 'Ann Author ', publisher: 'Some Press' }), '© 2027 Ann Author. Published by Some Press.')
  assert.equal(creditLine({ year: 2027, holder: 'Ann Author', publisher: ' ' }), '© 2027 Ann Author.')
})
