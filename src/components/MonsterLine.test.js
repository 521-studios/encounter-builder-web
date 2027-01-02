import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import MonsterLine from './MonsterLine.jsx'

afterEach(() => cleanup())

const entry = {
  name: 'Goblin Warrior',
  sources: [{ name: 'Bestiary', page: 192 }],
  stat_block: {
    creature_type: { level: -1 },
    sources: [{ name: 'Bestiary', page: 192 }],
    senses: { perception: { value: 5 } },
  },
}
const entryOf = (id) => (id === 'Monsters:1' ? entry : null)
const noop = () => {}

test('MonsterLine renders the book-style creature header (name+count / CREATURE level / source / initiative)', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 3, nickname: '', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Goblin Warrior\u00a0\(3\)/)
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE -1')
  assert.match(screen.getByTestId('monster-header-init').textContent, /Initiative Perception \+5/)
  assert.match(container.textContent, /Bestiary\u00a0192/) // source book + page
})

test('MonsterLine omits "(1)" for a single creature and shifts level for elite', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 1, nickname: '', adjustment: 'elite' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.doesNotMatch(container.textContent, /\(1\)/)
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 1') // elite moves -1 by 2
})

test('MonsterLine shows the search picker (no header) when no monster is chosen', () => {
  const monster = { ref: { game_id: '' }, count: 1, nickname: '', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.queryByTestId('monster-header'), null)
  assert.ok(container.querySelector('.monster-search'))
})

// bd_521Studios-t04v: a templated monster carries its resolved creature in ref.json.
// gameIdsInEncounter skips derived refs, so entryOf(base) is null — the line must read
// the snapshot (name + header) rather than showing "Loading…" forever or falling back
// to the raw game_id. Base game_id 'Monsters:99' is absent from entryOf to simulate the
// un-prefetched base.
test('MonsterLine reads a templated monster from its ref.json snapshot (no Loading…, snapshot name + level)', () => {
  const monster = {
    ref: {
      base: { game_id: 'Monsters:99' },
      modifications: [{ template_game_id: 'elite', template_name: 'Elite' }],
      json: {
        name: 'Elite Goblin Warrior',
        stat_block: { creature_type: { level: 2 }, senses: { perception: { value: 5 } } },
      },
    },
    count: 1,
    nickname: '',
    adjustment: 'none',
  }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.doesNotMatch(container.textContent, /Loading…/) // snapshot present → not loading
  assert.match(container.textContent, /Elite Goblin Warrior/) // name from snapshot, not raw game_id
  assert.doesNotMatch(container.textContent, /Monsters:99/) // never the raw base game_id
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 2') // snapshot level
})

test('MonsterLine says it is loading, not the raw id, for a pristine ref whose base entry has not loaded', () => {
  const monster = { ref: { game_id: 'Monsters:99' }, count: 1, nickname: '', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Loading creature…/) // no entry, no snapshot → genuinely loading
  assert.doesNotMatch(container.textContent, /Monsters:99/)
})

test('MonsterLine: a failed lookup says so, names the id muted, and retries', () => {
  let retried = 0
  const monster = { ref: { game_id: 'Monsters:99' }, count: 1, nickname: '', adjustment: 'none' }
  const { container } = render(
    <MonsterLine monster={monster} entryOf={entryOf} entryFailed={(g) => g === 'Monsters:99'} onRetry={() => retried++} onChange={noop} onRemove={noop} />,
  )
  assert.match(container.textContent, /Couldn't load this creature/)
  assert.equal(container.querySelector('.entry-failed-id').textContent, 'Monsters:99')
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading creature' }))
  assert.equal(retried, 1)
})

test('MonsterLine falls back to snapshot.stat_block.name when the snapshot has no top-level name', () => {
  // Some resolved snapshots carry the name only under stat_block; the fallback chain
  // must reach it before the raw game_id.
  const monster = {
    ref: {
      base: { game_id: 'Monsters:99' },
      modifications: [{ template_game_id: 'elite', template_name: 'Elite' }],
      json: { stat_block: { name: 'Weak Slurk', creature_type: { level: 1 } } },
    },
    count: 1,
    nickname: '',
    adjustment: 'none',
  }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Weak Slurk/) // from stat_block.name
  assert.doesNotMatch(container.textContent, /Monsters:99/) // never the raw base game_id
})

test('MonsterLine: default (no custom name) shows just the book name, no real-name line', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 1, nickname: '', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Goblin Warrior/)
  assert.equal(container.querySelector('.monster-header-realname'), null)
})

test('MonsterLine: a custom name becomes the title (+count); the book name drops to a line above the source', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 2, nickname: 'Chief Ripnugget', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Chief Ripnugget\u00a0\(2\)/) // custom title + count
  assert.equal(container.querySelector('.monster-header-realname').textContent, 'Goblin Warrior') // book name below
})

test('MonsterLine: a nickname does not flash as a real-name line while the entry is still loading', () => {
  // Entry unresolved (entryOf → null for Monsters:99) + a nickname set: bookName is empty,
  // so the name must NOT read as custom — otherwise the game_id would flash as a real-name
  // line under the title until the entry loads.
  const monster = { ref: { game_id: 'Monsters:99' }, count: 1, nickname: 'Chief', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-header-realname'), null) // no real-name line while loading
  assert.match(container.textContent, /Chief/) // the stored name stands in while loading
  assert.doesNotMatch(container.textContent, /Monsters:99/)
})

test('MonsterLine: the edit link reveals a name field that writes the nickname', () => {
  let captured = null
  const monster = { ref: { game_id: 'Monsters:1' }, count: 1, nickname: '', adjustment: 'none' }
  render(<MonsterLine monster={monster} entryOf={entryOf} onChange={(m) => (captured = m)} onRemove={noop} />)
  fireEvent.click(screen.getByRole('button', { name: 'edit' }))
  fireEvent.change(screen.getByLabelText('monster name'), { target: { value: 'Boss' } })
  assert.equal(captured.nickname, 'Boss')
})

test('MonsterLine shows one killed toggle per creature only when onKill is given (we5k.2.4)', () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 2, nickname: '', adjustment: 'none' }
  const { rerender } = render(<MonsterLine monster={monster} itemId="m1" entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.queryByTestId('monster-kills'), null) // prepared: no toggles

  const calls = []
  const kills = { 'm1:2': { killed: true } }
  rerender(<MonsterLine monster={monster} itemId="m1" kills={kills} onKill={(k, v) => calls.push([k, v])} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  const first = screen.getByLabelText('Goblin Warrior #1 killed')
  assert.equal(first.checked, false)
  assert.equal(screen.getByLabelText('Goblin Warrior #2 killed').checked, true)
  fireEvent.click(first)
  assert.deepEqual(calls, [['m1:1', true]])

  rerender(<MonsterLine monster={monster} itemId="m1" kills={kills} onKill={noop} disabled entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(screen.getByTestId('monster-kills').textContent, 'Killed: #2 of 2') // released: said, not a tick box
})

test('MonsterLine shows hzg8 override lines and an initiative override in place of Perception', () => {
  const monster = {
    ref: {
      base: { game_id: 'Monsters:1' },
      modifications: [{ instance_overrides: { pronouns: 'she/her', alignment: 'CE', initiative: 'Stealth +9', tweaks: [] } }],
      json: entry,
    },
    count: 1,
    nickname: 'Tangletop',
    adjustment: 'none',
  }
  const { container } = render(<MonsterLine monster={monster} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(container.textContent, /Tangletop/)
  assert.equal(screen.getByTestId('monster-header-identity').textContent, 'she/her · CE')
  const init = screen.getByTestId('monster-header-init')
  assert.equal(init.textContent, 'Initiative Stealth +9')
  assert.ok(init.classList.contains('overridden'))
})

// jxr8: a custom creature (stat block in ref.json, no catalog id) renders its header,
// not the empty search picker.
test('MonsterLine renders a custom creature from ref.json', () => {
  const json = { name: 'Ssalarn', stat_block: { creature_type: { level: 2 }, senses: { perception: { value: 8 } } } }
  const monster = { ref: { json }, count: 1, nickname: '', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={monster} entryOf={() => null} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-search'), null)
  assert.match(container.textContent, /Ssalarn/)
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 2')
})

test('syys: an elite or weak creature says so in its header, like the book (ELITE GOBLIN WARRIOR)', () => {
  const elite = { ref: { game_id: 'Monsters:1' }, count: 1, nickname: '', adjustment: 'elite' }
  render(<MonsterLine monster={elite} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.ok(screen.getByRole('button', { name: 'show stat block for Elite Goblin Warrior' }))
  assert.equal(screen.getByTestId('monster-header-level').textContent, 'CREATURE 1')
})

test('syys: a typed name replaces the whole title; the templated book name shows under it', () => {
  const zombie = { ref: { base: { game_id: 'Monsters:1' }, modifications: [{ template_game_id: 'z', template_name: 'Zombie' }] }, count: 1, nickname: 'Shambling Sentry', adjustment: 'none' }
  const { container } = render(<MonsterLine monster={zombie} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.ok(screen.getByRole('button', { name: 'show stat block for Shambling Sentry' }))
  assert.equal(container.querySelector('.monster-header-realname').textContent, 'Zombie Goblin Warrior')
  fireEvent.click(screen.getByRole('button', { name: 'edit' }))
  assert.equal(screen.getByRole('textbox', { name: 'monster name' }).placeholder, 'Zombie Goblin Warrior')
})

test('jvbn: a Monster Lab creature cites the Lab and its base; the count stays with the name', () => {
  const lab = { ref: { base: { game_id: 'Monsters:1' }, modifications: [{ kind: 'template', id: 's1', v: 1, params: { name: 'Zombie' } }], json: { name: 'Rotting Captain' } }, count: 4, adjustment: 'none' }
  const { container } = render(<MonsterLine monster={lab} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-header-source').textContent, 'Monster Lab creature, based on Goblin Warrior (Bestiary pg.\u00a0192)')
  assert.match(container.querySelector('.monster-expand').textContent, /Rotting Captain\u00a0\(4\)$/)
  const tweaked = render(<MonsterLine monster={{ ...lab, lab_record: { name: 'Goblin Warrior' } }} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.match(tweaked.container.querySelector('.monster-header-source').textContent, /^Bestiary/, '94yz: changed in its row but not named: still the book')
  const scratch = { ref: { json: { name: 'Bog Thing', lab: { id: 'c1' } } }, count: 1, adjustment: 'none' }
  const r2 = render(<MonsterLine monster={scratch} entryOf={entryOf} onChange={noop} onRemove={noop} />)
  assert.equal(r2.container.querySelector('.monster-header-source').textContent, 'Monster Lab creature')
})

test('jvbn: a Lab creature whose base hasn\'t loaded reads just "Monster Lab"', () => {
  const lab = { ref: { base: { game_id: 'Monsters:404' }, modifications: [{ kind: 'template', id: 's1', v: 1, params: {} }], json: { name: 'Rotting Captain' } }, count: 1, adjustment: 'none' }
  const { container } = render(<MonsterLine monster={lab} entryOf={() => null} onChange={noop} onRemove={noop} />)
  assert.equal(container.querySelector('.monster-header-source').textContent, 'Monster Lab creature')
})

// h1hn.20.5: the Monster Lab tab keeps the pick's /ref as the row's ref.
test('MonsterLine: a Monster Lab pick stores its /ref; a 503 says it is being rebuilt', async () => {
  const { monsterLab } = await import('../api/monsterlab.js')
  const real = { ...monsterLab }
  const labRef = { base: { game_id: 'g1', version: '1.4' }, modifications: [{ kind: 'bonus', id: 's1', v: 1, params: {} }], json: { name: 'Altered Drake' } }
  let fail = true
  monsterLab.search = async () => [{ id: 'c1', name: 'Altered Drake', level: 5, size: 'Large', traits: [] }]
  monsterLab.ref = async (id) => {
    assert.equal(id, 'c1')
    if (fail) throw Object.assign(new Error('x'), { status: 503 })
    return labRef
  }
  try {
    const changes = []
    render(<MonsterLine monster={{ ref: { game_id: '' }, count: 1 }} entryOf={entryOf} onChange={(m) => changes.push(m)} onRemove={noop} />)
    fireEvent.click(screen.getByTestId('monster-source-lab'))
    fireEvent.click((await screen.findAllByTestId('lab-result'))[0])
    assert.match((await screen.findByRole('alert')).textContent, /being rebuilt/)
    assert.equal(changes.length, 0)
    fail = false
    fireEvent.click(screen.getAllByTestId('lab-result')[0])
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(changes.at(-1).ref, labRef)
  } finally {
    Object.assign(monsterLab, real)
  }
})

test('MonsterLine: only the last Monster Lab pick lands', async () => {
  const { monsterLab } = await import('../api/monsterlab.js')
  const real = { ...monsterLab }
  const wait = {}
  monsterLab.search = async () => [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
  monsterLab.ref = (id) => new Promise((resolve) => (wait[id] = () => resolve({ game_id: id })))
  try {
    const changes = []
    render(<MonsterLine monster={{ ref: { game_id: '' }, count: 1 }} entryOf={entryOf} onChange={(m) => changes.push(m)} onRemove={noop} />)
    fireEvent.click(screen.getByTestId('monster-source-lab'))
    const rows = await screen.findAllByTestId('lab-result')
    fireEvent.click(rows[0])
    fireEvent.click(rows[1])
    wait.b()
    await new Promise((r) => setTimeout(r, 0))
    wait.a()
    await new Promise((r) => setTimeout(r, 0))
    assert.deepEqual(changes.map((m) => m.ref.game_id), ['b'])
  } finally {
    Object.assign(monsterLab, real)
  }
})

test('MonsterLine: the Monster Lab tab searches community creatures too (h1hn.20.4)', async () => {
  const { monsterLab } = await import('../api/monsterlab.js')
  const real = { ...monsterLab }
  const scopes = []
  monsterLab.search = async (q, { scope }) => (scopes.push(scope), [{ id: scope, name: scope }])
  monsterLab.ref = async (id) => ({ game_id: id })
  try {
    const changes = []
    render(<MonsterLine monster={{ ref: { game_id: '' }, count: 1 }} entryOf={entryOf} onChange={(m) => changes.push(m)} onRemove={noop} />)
    fireEvent.click(screen.getByTestId('monster-source-lab'))
    fireEvent.click(await screen.findByTestId('lab-scope-community'))
    await waitFor(() => assert.ok(scopes.includes('community')), { timeout: 5000 }) // the search waits for typing to stop; CI can be slow
    fireEvent.click((await screen.findAllByTestId('lab-result'))[0])
    await waitFor(() => assert.deepEqual(changes.at(-1)?.ref, { game_id: 'community' }))
  } finally {
    Object.assign(monsterLab, real)
  }
})

// ribnv: one line per row names every creature whose kill never reached Let's Roll.
test("MonsterLine names the creatures Let's Roll didn't hear about in one line", () => {
  const monster = { ref: { game_id: 'Monsters:1' }, count: 4, nickname: '', adjustment: 'none' }
  const down = { killed: true, notSent: true }
  const up = { killed: false, notSent: true }
  for (const [kills, mark] of [
    [{ 'm:1': { killed: true }, 'm:3': down }, '#3 down'],
    [{ 'm:1': down, 'm:3': down }, '#1 and #3 down'],
    [{ 'm:1': down, 'm:3': down, 'm:4': down }, '#1, #3 and #4 down'],
    [{ 'm:1': down, 'm:2': up }, '#1 down and #2 back up'],
  ]) {
    const { unmount } = render(<MonsterLine monster={monster} itemId="m" kills={kills} onKill={noop} entryOf={entryOf} onChange={noop} onRemove={noop} />)
    const lines = screen.getByTestId('monster-kills').querySelectorAll('[role=status] p')
    assert.deepEqual([...lines].map((p) => p.textContent), [`Saved here, but Let's Roll didn't get it. Mark ${mark} there too.`])
    unmount()
  }
})

test('on0km: an unloaded creature’s kill box names it without its id', () => {
  const { container } = render(<MonsterLine monster={{ ref: { game_id: 'M:9' }, count: 1, loadout: [] }} itemId="c1" entryOf={() => null} kills={{}} onKill={noop} onChange={noop} onRemove={noop} />)
  assert.ok(container.querySelector('[aria-label="Creature (not loaded) killed"]'), container.innerHTML)
  assert.doesNotMatch(container.innerHTML, /M:9/)
})
