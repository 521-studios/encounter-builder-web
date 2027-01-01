import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { creatureText, customBlock, customField, setCreatureText, setCustomField, customBlockEmpty, customCreaturesLeftOut, isCustomRef, leftOutName, parsePastedBlock } from './model.js'
import AfflictionLine from './components/AfflictionLine.jsx'
import CustomBlockEditor from './components/CustomBlockEditor.jsx'
import { LeftOutOfPush } from './components/EncounterEditor.jsx'
import MonsterLine from './components/MonsterLine.jsx'
import HazardLine from './components/HazardLine.jsx'

afterEach(() => cleanup())
const noop = () => {}

test('customBlock: pfsrd2-shaped per the ruling (no ids, sources [], no marker)', () => {
  const c = customBlock('monster')
  assert.equal(c['game-obj'], 'Monsters')
  assert.equal(c.type, 'creature')
  assert.deepEqual(c.sources, [])
  for (const k of ['game-id', 'aonid', 'entry-id', 'custom']) assert.ok(!(k in c), k)
  assert.equal(customBlock('hazard')['game-obj'], 'Hazards')
  assert.equal(customBlock('affliction').type, 'affliction')
  assert.ok(isCustomRef({ json: c }))
  assert.ok(!isCustomRef({ base: { game_id: 'x' }, json: c }))
})

test('setCustomField writes where the catalog keeps it and keeps unknown fields', () => {
  let j = { ...customBlock('monster'), extra: 1, stat_block: { type: 'stat_block', name: '', defense: { ac: { value: 18 } } } }
  j = setCustomField(j, 'monster', 'name', 'Mud Wight')
  j = setCustomField(j, 'monster', 'level', 3)
  j = setCustomField(j, 'monster', 'hp', 45)
  assert.equal(j.name, 'Mud Wight')
  assert.equal(j.stat_block.name, 'Mud Wight')
  assert.equal(j.stat_block.creature_type.level, 3)
  assert.deepEqual(j.stat_block.defense.hitpoints, [{ hp: 45 }])
  assert.equal(j.stat_block.defense.ac.value, 18)
  assert.equal(j.extra, 1)
  assert.equal(customField(setCustomField(j, 'monster', 'level', undefined), 'monster', 'level'), undefined)
  const a = setCustomField(customBlock('affliction'), 'affliction', 'affliction_type', 'curse')
  assert.equal(a['game-obj'], 'Curses')
  assert.equal(a.affliction.affliction_type, 'curse')
})

test('customBlockEmpty: neither name nor level', () => {
  assert.ok(customBlockEmpty(customBlock('hazard'), 'hazard'))
  assert.ok(!customBlockEmpty(setCustomField(customBlock('hazard'), 'hazard', 'level', 0), 'hazard'))
})

test('customCreaturesLeftOut mirrors the API: custom creatures without a name or integer HP', () => {
  const line = (id, ref) => ({ id, type: 'monster', monster: { ref } })
  const ok = setCustomField(setCustomField(customBlock('monster'), 'monster', 'name', 'A'), 'monster', 'hp', 10)
  const enc = {
    content: [
      line('cat', { game_id: 'gob' }),
      line('ok', { json: ok }),
      line('nohp', { json: setCustomField(customBlock('monster'), 'monster', 'name', 'B') }),
      line('frac', { json: setCustomField(ok, 'monster', 'hp', 2.5) }),
      line('noname', { json: setCustomField(ok, 'monster', 'name', '  ') }),
      line('zero', { json: setCustomField(ok, 'monster', 'hp', 0) }),
      line('max', { json: setCustomField(ok, 'monster', 'hp', 2147483647) }),
      line('big', { json: setCustomField(ok, 'monster', 'hp', 2147483648) }),
      line('str', { json: setCustomField(ok, 'monster', 'hp', '30') }),
      { id: 'h', type: 'hazard', monster: { ref: { json: customBlock('hazard') } } },
    ],
  }
  assert.deepEqual(customCreaturesLeftOut(enc).map((c) => c.id), ['nohp', 'frac', 'noname', 'zero', 'big', 'str'])
})

test('MonsterLine: "or write your own" makes a custom block, which opens on its fields', () => {
  let got
  render(<MonsterLine monster={{ ref: { game_id: '' }, count: 1 }} entryOf={() => null} onChange={(m) => (got = m)} onRemove={noop} />)
  fireEvent.click(screen.getByText('or write your own'))
  assert.ok(isCustomRef(got.ref))
  cleanup()
  let edited
  render(<MonsterLine monster={got} entryOf={() => null} onChange={(m) => (edited = m)} onRemove={noop} />)
  assert.match(document.body.textContent, /No details yet/)
  fireEvent.change(screen.getByLabelText('custom creature HP'), { target: { value: '30' } })
  assert.equal(edited.ref.json.stat_block.defense.hitpoints[0].hp, 30)
})

test('HazardLine: a released custom hazard shows its fields read-only', () => {
  const json = setCustomField(setCustomField(customBlock('hazard'), 'hazard', 'name', 'Slick Floor'), 'hazard', 'level', 1)
  render(<HazardLine hazard={{ ref: { json }, count: 1 }} entryOf={() => null} disabled onChange={noop} onRemove={noop} />)
  fireEvent.click(screen.getByRole('button', { name: /show stat block/ }))
  assert.equal(screen.queryByLabelText('custom hazard name'), null)
  assert.equal(document.querySelector('.facts').textContent, 'NameSlick FloorLevel1')
  assert.equal(screen.getByTestId('hazard-header-level').textContent, 'HAZARD 1')
})

test('CustomBlockEditor: every field writes its path; an emptied level is unset', () => {
  const edits = []
  const field = (kind, json) => {
    cleanup()
    render(<CustomBlockEditor kind={kind} json={json} onChange={(j) => edits.push(j)} />)
  }
  field('hazard', setCustomField(customBlock('hazard'), 'hazard', 'level', 4))
  fireEvent.change(screen.getByLabelText('custom hazard name'), { target: { value: 'Pit' } })
  assert.equal(edits.at(-1).hazard.name, 'Pit')
  fireEvent.change(screen.getByLabelText('custom hazard level'), { target: { value: '' } })
  assert.equal(customField(edits.at(-1), 'hazard', 'level'), undefined)
  fireEvent.change(screen.getByLabelText('custom hazard complexity'), { target: { value: 'Complex' } })
  assert.equal(edits.at(-1).hazard.complexity, 'Complex')
  field('affliction', customBlock('affliction'))
  fireEvent.change(screen.getByLabelText('custom affliction type'), { target: { value: 'curse' } })
  assert.equal(edits.at(-1)['game-obj'], 'Curses')
})

test('AfflictionLine and HazardLine: "or write your own" makes a block that opens on its fields', () => {
  for (const [Line, prop, kind] of [[AfflictionLine, 'affliction', 'affliction'], [HazardLine, 'hazard', 'hazard']]) {
    cleanup()
    let got
    render(<Line {...{ [prop]: { ref: { game_id: '' }, count: 1 } }} entryOf={() => null} onChange={(l) => (got = l)} onRemove={noop} />)
    fireEvent.click(screen.getByText('or write your own'))
    assert.deepEqual(got.ref, { json: customBlock(kind) })
    cleanup()
    render(<Line {...{ [prop]: got }} entryOf={() => null} onChange={noop} onRemove={noop} />)
    assert.ok(screen.getByLabelText(`custom ${kind} name`), `${kind} opens on its fields`)
    assert.match(document.body.textContent, /No details yet/)
  }
})

test('LeftOutOfPush names left-out creatures (nickname, then block name), or renders nothing', () => {
  const named = setCustomField(customBlock('monster'), 'monster', 'name', 'Bog Thing')
  const enc = {
    content: [
      { id: 'a', type: 'monster', monster: { ref: { json: named }, nickname: '' } },
      { id: 'b', type: 'monster', monster: { ref: { json: named }, nickname: 'Big Boss' } },
      { id: 'c', type: 'monster', monster: { ref: { json: customBlock('monster') } } },
    ],
  }
  assert.deepEqual(customCreaturesLeftOut(enc).map(leftOutName), ['Bog Thing', 'Big Boss', 'an unnamed creature'])
  render(<LeftOutOfPush enc={enc} />)
  assert.match(screen.getByTestId('push-left-out').textContent, /name and HP: Bog Thing, Big Boss, an unnamed creature/)
  cleanup()
  const { container } = render(<LeftOutOfPush enc={{ content: [{ id: 'x', type: 'monster', monster: { ref: { game_id: 'gob' } } }] }} />)
  assert.equal(container.innerHTML, '')
})

// gql1.7 PR 3: paste a pfsrd2 block.
test('parsePastedBlock: one JSON object with a name; the API wrapper is unwrapped; the rest is kept', () => {
  assert.match(parsePastedBlock('{nope', 'monster').error, /isn't JSON/)
  assert.match(parsePastedBlock('[1]', 'monster').error, /JSON object/)
  assert.match(parsePastedBlock('"Goblin"', 'monster').error, /JSON object/)
  assert.match(parsePastedBlock('{"name":"  "}', 'monster').error, /no name/)
  assert.match(parsePastedBlock('{"name":{"a":1}}', 'monster').error, /no name/) // would crash as a React child
  assert.match(parsePastedBlock('{"name":7}', 'monster').error, /no name/)
  assert.match(parsePastedBlock('{"entry":"str"}', 'monster').error, /no name/)
  assert.match(parsePastedBlock('{"entry":{}}', 'monster').error, /no name/)
  assert.deepEqual(parsePastedBlock('{"name":"X","entry":{"name":"Y"}}', 'monster').json, { name: 'X', entry: { name: 'Y' } }) // named: kept as pasted
  const block = { name: 'Bog Hag', 'game-obj': 'Monsters', stat_block: { statistics: { str: 4 } }, extra: [1] }
  assert.deepEqual(parsePastedBlock(JSON.stringify(block), 'monster').json, block)
  assert.deepEqual(parsePastedBlock(JSON.stringify({ entry: block }), 'monster').json, block)
})

test('parsePastedBlock: a block of another kind is refused, in every direction; one that says no kind fits any slot', () => {
  const blocks = {
    monster: [{ type: 'creature' }, { 'game-obj': 'Monsters' }, { stat_block: {} }],
    hazard: [{ type: 'hazard' }, { 'game-obj': 'Hazards' }, { hazard: {} }],
    affliction: [{ type: 'affliction' }, { 'game-obj': 'Diseases' }, { 'game-obj': 'Curses' }, { 'game-obj': 'Afflictions' }, { affliction: {} }],
  }
  const said = { monster: "That's a creature. Paste it in a creature slot.", hazard: "That's a hazard. Paste it in a hazard slot.", affliction: "That's an affliction. Paste it in an affliction slot." }
  for (const [is, list] of Object.entries(blocks))
    for (const b of list)
      for (const slot of Object.keys(blocks)) {
        const r = parsePastedBlock(JSON.stringify({ name: 'X', ...b }), slot)
        if (slot === is) assert.ok(r.json, `${JSON.stringify(b)} in a ${slot} slot`)
        else assert.equal(r.error, said[is], `${JSON.stringify(b)} in a ${slot} slot`)
      }
  for (const slot of Object.keys(blocks)) {
    assert.ok(parsePastedBlock('{"name":"X","level":2}', slot).json)
    assert.ok(parsePastedBlock('{"name":"X","type":"constructor","game-obj":"toString"}', slot).json) // not a kind
  }
  assert.equal(parsePastedBlock('{"name":"X","type":"hazard","stat_block":{}}', 'monster').error, said.hazard) // type wins
})

test('pasting a stat block replaces the custom block as soon as it parses; a bad paste says why', () => {
  let got
  const json = customBlock('hazard')
  render(<CustomBlockEditor kind="hazard" json={json} onChange={(j) => (got = j)} />)
  fireEvent.click(screen.getByText('paste a stat block (JSON)'))
  const box = screen.getByLabelText('hazard stat block JSON')
  fireEvent.change(box, { target: { value: '{"hazard":{}}' } })
  assert.equal(screen.getByRole('alert').textContent, 'That block has no name.')
  assert.equal(got, undefined)
  fireEvent.change(box, { target: { value: '{"name":"Bog Hag","type":"creature"}' } })
  assert.equal(screen.getByRole('alert').textContent, "That's a creature. Paste it in a creature slot.")
  assert.equal(got, undefined)
  fireEvent.change(box, { target: { value: '{"name":"Slick Floor","hazard":{"level":1}}' } })
  assert.deepEqual(got, { name: 'Slick Floor', hazard: { level: 1 } })
  assert.equal(screen.queryByLabelText('hazard stat block JSON'), null) // closed
  assert.equal(screen.getByRole('status').textContent, 'Replaced with the pasted Slick Floor.')
  cleanup()
  render(<CustomBlockEditor kind="hazard" json={json} disabled onChange={noop} />)
  assert.equal(screen.queryByText('paste a stat block (JSON)'), null) // not on a released encounter
})

test('a pasted full creature shows the library stat block under its fields', () => {
  const json = {
    name: 'Bog Hag',
    'game-obj': 'Monsters',
    type: 'creature',
    sources: [],
    stat_block: {
      name: 'Bog Hag',
      creature_type: { level: 3, traits: [] },
      senses: { perception: { value: 9 } },
      statistics: { str: 4, dex: 2, con: 3, int: 1, wis: 2, cha: 3 },
      defense: { hitpoints: [{ hp: 45 }], ac: { value: 18 }, saves: {} },
      offense: { speed: {} },
    },
  }
  render(<MonsterLine monster={{ ref: { json }, count: 1 }} entryOf={() => null} onChange={noop} onRemove={noop} />)
  fireEvent.click(screen.getByRole('button', { name: /show stat block/ }))
  assert.ok(screen.getByLabelText('custom creature name'))
  assert.match(document.body.textContent, /Perception \+?9/)
})

test('paste: clearing the text clears the error, and cancel closes without changing the block', () => {
  let calls = 0
  render(<CustomBlockEditor kind="monster" json={customBlock('monster')} onChange={() => calls++} />)
  fireEvent.click(screen.getByText('paste a stat block (JSON)'))
  const box = screen.getByLabelText('creature stat block JSON')
  fireEvent.change(box, { target: { value: '{oops' } })
  assert.ok(screen.getByRole('alert'))
  fireEvent.change(box, { target: { value: '' } })
  assert.equal(screen.queryByRole('alert'), null)
  fireEvent.change(box, { target: { value: '{oops' } })
  fireEvent.click(screen.getByText('cancel'))
  assert.equal(screen.queryByLabelText('creature stat block JSON'), null)
  assert.equal(screen.queryByRole('alert'), null)
  assert.equal(calls, 0)
})

// l5qvq: a homebrew creature's own text.
test('a creature’s text is the section called what it is: written, renamed with it, and gone once emptied', () => {
  let j = setCustomField(customBlock('monster'), 'monster', 'name', 'Bog Thing')
  const bare = j
  assert.equal(creatureText(j), '')
  j = setCreatureText(j, '**Slam** +5')
  assert.deepEqual(j.sections, [{ name: 'Bog Thing', type: 'section', text: '**Slam** +5' }])
  j = setCustomField(j, 'monster', 'name', 'Mire Thing')
  assert.equal(j.sections[0].name, 'Mire Thing', 'or the block would fold it under the old name')
  assert.equal(creatureText(j), '**Slam** +5')
  assert.deepEqual(setCreatureText(setCustomField(j, 'monster', 'name', 'Bog Thing'), ''), bare)
})

test('a creature’s other sections, and what else its own one holds, are left as they are', () => {
  const lore = { name: 'Bog Lore', text: 'Old.' }
  const side = { name: 'Bog Hag', subtype: 'sidebar', text: 'Aside.' }
  const own = { name: 'Bog Hag', text: 'Mine.', links: [1] }
  const j = { name: 'Bog Hag', stat_block: {}, sections: [side, lore, own] }
  assert.equal(creatureText(j), 'Mine.')
  assert.deepEqual(setCreatureText(j, 'New.').sections, [{ type: 'section', ...own, text: 'New.' }, side, lore])
  assert.deepEqual(setCreatureText(j, '').sections, [{ type: 'section', name: 'Bog Hag', links: [1] }, side, lore])
  assert.deepEqual(setCreatureText({ name: 'X', sections: [lore] }, 'Mine.').sections.map((s) => s.text), ['Mine.', 'Old.'])
  assert.equal(setCustomField(j, 'monster', 'name', 'Hag').sections[2].name, 'Bog Lore')
  for (const sections of [null, {}, 'x', [null], [{ name: 'X', text: 7 }]]) {
    assert.equal(creatureText({ name: 'X', sections }), '')
    assert.equal(creatureText(setCreatureText({ name: 'X', sections }, 'Mine.')), 'Mine.')
  }
})

test('a name typed a letter at a time never takes another section for the creature’s text', () => {
  const type = (j, ...names) => names.reduce((x, n) => setCustomField(x, 'monster', 'name', n), j)
  const lore = { name: 'Bog', text: 'Lore.' }
  const both = type({ name: 'Bog Hag', sections: [lore, { name: 'Bog Hag', text: 'Mine.' }] }, 'Bog H', 'Bog', '', 'B', 'Bog', 'Bog K')
  assert.deepEqual(both.sections, [{ type: 'section', name: 'Bog K', text: 'Mine.' }, lore])
  const none = type({ name: 'Bo', sections: [lore] }, 'Bog', 'Bog K')
  assert.deepEqual(none.sections, [lore], 'and leaves nothing behind')
  assert.equal(creatureText(type({ name: 'Bo', sections: [lore] }, 'Bog')), '')
  const intro = { text: 'Intro.' }
  const named = type({ name: 'Ab', sections: [intro, { name: 'Ab', text: 'Mine.' }] }, 'Abc')
  assert.deepEqual([creatureText(named), named.sections[1]], ['Mine.', intro])
  assert.equal(creatureText(setCreatureText(named, '')), '', 'emptied, the next one doesn’t fill the box')
})

test('a creature’s text is its box or drawn, never both; typing keeps the box, Done and a closed card draw it', () => {
  let ref = { json: customBlock('monster') }
  const row = (props) => <MonsterLine monster={{ ref, count: 1 }} entryOf={() => null} onChange={(m) => (ref = m.ref)} onRemove={noop} {...props} />
  let view = render(row())
  const again = () => { cleanup(); view = render(row()) }
  const box = () => screen.queryByLabelText('custom creature text')
  const type = (value) => { fireEvent.change(box(), { target: { value } }); view.rerender(row()) }
  const press = (name) => fireEvent.click(screen.getByRole('button', { name }))
  assert.notEqual(document.activeElement, box(), 'an empty box doesn’t take the focus')
  assert.equal(screen.queryByRole('button', { name: 'Done' }), null)
  type('*')
  type('**Slam** +5 to hit')
  assert.ok(box())
  assert.equal(screen.queryByText('Slam'), null)
  assert.equal(screen.queryByText('No details yet'), null)
  press('Done')
  assert.equal(box(), null)
  assert.equal(screen.getByText('Slam').tagName, 'STRONG')
  assert.equal(document.activeElement, screen.getByRole('button', { name: 'Edit text' }))
  press('Edit text')
  assert.equal(document.activeElement, box())
  assert.equal(screen.queryByText('Slam'), null)
  type('')
  type('**Bite** +6')
  assert.ok(box(), 'emptied and started again')
  again()
  assert.equal(box(), null, 'a card opens on the drawn text')
  assert.ok(screen.getByText('Bite'))
  cleanup()
  render(row({ disabled: true }))
  assert.ok(screen.getByText('Bite'))
  assert.equal(box(), null)
  assert.equal(screen.queryByRole('button', { name: 'Edit text' }), null)
  cleanup()
  for (const props of [{ kind: 'hazard', json: customBlock('hazard') }, { kind: 'monster', json: customBlock('monster'), fields: false }]) {
    render(<CustomBlockEditor {...props} onChange={noop} />)
    assert.equal(box(), null)
    cleanup()
  }
})

test('while a stat block’s text is open in its box, the rest of the block stays; a paste closes the box', async () => {
  const block = (text) => ({ name: 'Bog', schema_version: 1.4, stat_block: { name: 'Bog', statistics: { str: 4 } }, sections: [{ name: 'Bog', text }, { name: 'Lair', text: 'A well.' }] })
  let ref = { json: block('**Slam** +5') }
  const row = () => <MonsterLine monster={{ ref, count: 1 }} entryOf={() => null} onChange={(m) => (ref = m.ref)} onRemove={noop} />
  const { rerender } = render(row())
  fireEvent.click(screen.getByRole('button', { name: /show stat block/ }))
  await screen.findByText('Slam')
  fireEvent.click(screen.getByRole('button', { name: 'Edit text' }))
  assert.equal(screen.queryByText('Slam'), null)
  assert.ok(screen.getByText('Lair'))
  assert.equal(ref.json.sections[0].text, '**Slam** +5')
  fireEvent.click(screen.getByText('paste a stat block (JSON)'))
  fireEvent.change(screen.getByLabelText('creature stat block JSON'), { target: { value: JSON.stringify(block('**Bite** +6')) } })
  rerender(row())
  await screen.findByText('Bite')
  assert.equal(screen.queryByLabelText('custom creature text'), null)
})

test('the text’s box and button take the focus only when they swap, not when the fields come back after the Lab', () => {
  const json = { name: 'Bog', stat_block: {}, sections: [{ name: 'Bog', text: 'Slam' }] }
  const row = (fields = true) => <><button type="button">other</button><CustomBlockEditor kind="monster" json={json} fields={fields} onChange={noop} /></>
  const { rerender } = render(row())
  const other = screen.getByRole('button', { name: 'other' })
  for (const name of ['Edit text', 'Done']) {
    fireEvent.click(screen.getByRole('button', { name }))
    assert.notEqual(document.activeElement, document.body)
    other.focus()
    rerender(row(false))
    rerender(row())
    assert.equal(document.activeElement, other, `after ${name}`)
  }
})
