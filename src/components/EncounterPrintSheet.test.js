import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import EncounterPrintSheet, { treasureName } from './EncounterPrintSheet.jsx'
import { CONTENT_TYPE_LABELS } from '../model.js'
import { fillEntryIds, forgetEntryIds } from '../entryIds.js'

afterEach(() => cleanup())

// A budget stub with the fields both the sheet header and the reused TreasureBudget
// panel read. No monsters/hazards/afflictions in these fixtures, so the lazy *View
// components (which fetch on mount) never render — the sheet's own read-only
// metadata is what's under test. entryOf resolves treasure catalog item names.
const entries = { 'Items:1': { name: 'Healing Potion' } }
const budget = {
  cp: 6000,
  xp: 80,
  awardXp: 0,
  totalXp: 80,
  roomType: 'combat',
  threat: 'moderate',
  canonical: { threat: 'moderate' },
  xpPer4: 80,
  loading: false,
  unpricedCount: 0,
  unknownCount: 0,
  failedCount: 0,
  onRetry: () => {},
  entryOf: (id) => entries[id] || null,
}
const effectiveParty = { level: 1, size: 4 }
const noop = () => {}

const baseEnc = {
  name: 'The Flooded Wing',
  room_type: 'combat',
  monsters: [],
  hazards: [],
  afflictions: [],
  treasure: [],
  xp_awards: [],
  rewards: [],
  skill_checks: [],
  exits: [],
}

test('EncounterPrintSheet renders the title, difficulty, and budget summary line', () => {
  render(
    <EncounterPrintSheet enc={{ ...baseEnc, monsters: [{ ref: { game_id: 'M:1' }, count: 1 }] }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />,
  )
  assert.match(document.body.textContent, /The Flooded Wing/)
  assert.match(screen.getByTestId('print-difficulty').textContent, /Moderate, party level 1/)
  assert.match(document.body.textContent, /Treasure 60 gp/) // formatGp(6000cp)
  assert.match(document.body.textContent, /80 XP/)
  assert.match(document.body.textContent, /4 PCs/)
})

test('EncounterPrintSheet has a screen-only toolbar with print + close', () => {
  render(<EncounterPrintSheet enc={baseEnc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.ok(screen.getByRole('button', { name: /Save as PDF \/ Print/ }))
  assert.ok(screen.getByRole('button', { name: /Close/ }))
})

test('EncounterPrintSheet lists treasure by name+qty (catalog, custom, derived, masked)', () => {
  const enc = {
    ...baseEnc,
    treasure: [
      { ref: { game_id: 'Items:1' }, qty: 2, state: 'intact' },
      { ref: { json: { name: 'Peridot Bead', value_cp: 5000 } }, qty: 1, masked: true, mask_label: 'green stone' },
      // Derived (composed/runed): carries base + modifications; name lives on ref.json.
      { ref: { base: { game_id: 'Items:9' }, modifications: [{ effect_name: 'Striking' }], json: { name: '+1 Striking Dagger' }, price_cp: 3500 }, qty: 1 },
    ],
  }
  render(
    <EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />,
  )
  const items = screen.getAllByTestId('print-treasure-item').map((li) => li.textContent)
  assert.ok(items.some((t) => /2 × Healing Potion/.test(t)))          // catalog name via entryOf, qty prefix
  assert.ok(items.some((t) => /Peridot Bead \(masked: green stone\)/.test(t))) // custom name + mask note
  assert.ok(items.some((t) => /\+1 Striking Dagger/.test(t)))         // derived name from ref.json, not base game_id
  assert.doesNotMatch(document.body.textContent, /Items:1|Items:9/)       // never a raw game_id
})

test('treasureName: a nameless derived item is an item, not its id (on0km)', () => {
  assert.equal(treasureName({ ref: { base: { entry_id: 'w1', game_id: 'shared' }, modifications: [], json: {} } }), 'Item')
})

test('EncounterPrintSheet header shows the room type (not a difficulty band) for a non-combat room', () => {
  const nonCombat = { ...budget, roomType: 'social' }
  const enc = { ...baseEnc, room_type: 'social' }
  render(
    <EncounterPrintSheet enc={enc} budget={nonCombat} effectiveParty={effectiveParty} onClose={noop} />,
  )
  assert.match(screen.getByTestId('print-difficulty').textContent, /Social/) // roomTypeLabel branch
  assert.doesNotMatch(screen.getByTestId('print-difficulty').textContent, /level 1/)
})

// egmm: an untyped (Combat) room with nothing to fight shows no difficulty at all.
test('EncounterPrintSheet omits the difficulty for a Combat room with no challenges', () => {
  render(<EncounterPrintSheet enc={baseEnc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.queryByTestId('print-difficulty'), null)
  assert.match(document.body.textContent, /Treasure 60 gp/)
})

test('ieyli: a Combat room prints its difficulty once a table roll puts a creature in it', () => {
  const content = [{ id: 't', type: 'table', table: { name: 'Woods', die: 'd4', rows: [{ min: 1, max: 1, text: 'Wind.' }, { min: 2, max: 4, monster: { ref: { json: { name: 'Ogre' } }, count: 1 } }] } }]
  for (const [value, shown] of [[1, 0], [3, 1]]) {
    render(<EncounterPrintSheet enc={{ ...baseEnc, content, rolled: { t: [{ id: 'r', value }] } }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
    assert.equal(screen.queryAllByTestId('print-difficulty').length, shown, `rolled ${value}`)
    cleanup()
  }
})

test('EncounterPrintSheet renders XP awards, rewards, skill checks, and exits read-only', () => {
  const enc = {
    ...baseEnc,
    xp_awards: [{ amount: 30, reason: 'recruited Augrael' }],
    rewards: [{ kind: 'information', label: 'The Whispering Reeds' }],
    skill_checks: [{ skill: 'Perception', dc: 18 }],
    exits: [
      { to_encounter_id: 'e2', label: 'north door' },
      { to_encounter_id: '', label: 'Exterior' },
    ],
  }
  const siblings = [{ id: 'e2', name: 'The Sunken Vault' }]
  render(
    <EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} siblings={siblings} onClose={noop} />,
  )
  assert.match(document.body.textContent, /30 XP — recruited Augrael/)
  assert.match(document.body.textContent, /Information: The Whispering Reeds/)
  assert.match(document.body.textContent, /Perception DC 18/)
  assert.match(document.body.textContent, /The Sunken Vault \(north door\)/) // resolved sibling name + passage
  assert.match(document.body.textContent, /Exterior/)                        // external exit by label
})

test('EncounterPrintSheet renders rich skill checks (successes, alternatives, per-degree outcomes)', () => {
  const enc = {
    ...baseEnc,
    skill_checks: [{
      skill: 'Thievery', dc: 25, successes: 4,
      alternatives: [{ skill: 'Religion', dc: 20 }],
      outcomes: { crit_success: 'opens silently', failure: 'the lock jams' },
    }],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.match(document.body.textContent, /Thievery DC 25 ×4 or Religion DC 20/) // label with successes + alt
  assert.match(document.body.textContent, /Critical Success\s*opens silently/)
  assert.match(document.body.textContent, /Failure\s*the lock jams/)
})

test('EncounterPrintSheet omits entity sections entirely when empty (no lazy stat-block fetch)', () => {
  render(<EncounterPrintSheet enc={baseEnc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.queryByTestId('print-monster'), null)
  assert.equal(screen.queryByTestId('print-hazard'), null)
  assert.equal(screen.queryByTestId('print-affliction'), null)
})

test('EncounterPrintSheet prints content prose (markdown + box_text) in order; box_text is boxed (3zbl)', () => {
  const enc = {
    ...baseEnc,
    description: '', // migrated: legacy description cleared — must NOT be the source
    content: [
      { id: 'b1', type: 'box_text', markdown: { title: '', body: 'The reeds whisper as you enter.' } },
      { id: 'b2', type: 'markdown', markdown: { title: 'Tactics', body: 'The mitflits ambush from the water.' } },
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const blocks = screen.getAllByTestId('print-block')
  assert.equal(blocks.length, 2)
  assert.match(blocks[0].textContent, /The reeds whisper/) // box_text first, in list order
  assert.ok(blocks[0].className.includes('print-boxtext')) // read-aloud is boxed
  assert.match(blocks[1].textContent, /Tactics/)
  assert.match(blocks[1].textContent, /mitflits ambush/)
  assert.ok(!blocks[1].className.includes('print-boxtext')) // plain markdown is not boxed
})

test('EncounterPrintSheet falls back to legacy description for an un-migrated encounter (3zbl)', () => {
  const enc = { ...baseEnc, description: 'An old single-body encounter.' } // no content array
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.match(document.body.textContent, /An old single-body encounter\./)
})

test('EncounterPrintSheet does NOT resurrect a stale description for a MIGRATED encounter with no prose (3zbl guard)', () => {
  // content present (even empty) means migrated — the cleared-but-lingering description
  // must never print. Weakening the guard to `content?.length` would break exactly this.
  const enc = { ...baseEnc, content: [], description: 'STALE migrated-away body — must not print' }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.queryByTestId('print-block'), null)
  assert.doesNotMatch(document.body.textContent, /STALE/)
})

test('EncounterPrintSheet prints a treasure-pool header + its discovery gate, then the pool loot', () => {
  // The pool grouping + gate are the ugom structure the old category-grouped sheet
  // dropped entirely; the loot that follows the pool header is its find.
  const enc = {
    ...baseEnc,
    content: [
      { id: 'p1', type: 'pool', pool: { name: 'the altar', gate: { skill: 'Perception', dc: 18 } } },
      { id: 't1', type: 'treasure', treasure: { ref: { game_id: 'Items:1' }, qty: 1 } },
      { id: 'c1', type: 'coin', coin: { gp: 12 } },
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const pool = screen.getByTestId('print-pool')
  assert.match(pool.textContent, /the altar/)
  assert.match(pool.textContent, /found by Perception DC 18/) // discovery gate
  assert.match(screen.getByTestId('print-treasure-item').textContent, /Healing Potion/)
  assert.match(screen.getByTestId('print-coin').textContent, /12 gp/)
})

test('EncounterPrintSheet pool header variants: name-only (no gate span), skill-only + dc-only gates', () => {
  const enc = {
    ...baseEnc,
    content: [
      { id: 'p1', type: 'pool', pool: { name: 'the shelf', gate: null } },       // name only
      { id: 'p2', type: 'pool', pool: { name: 'the vault', gate: { skill: 'Perception', dc: 0 } } }, // skill, no DC
      { id: 'p3', type: 'pool', pool: { name: '', gate: { skill: '', dc: 20 } } },// DC only, no name
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const pools = screen.getAllByTestId('print-pool')
  assert.equal(pools.length, 3)
  assert.match(pools[0].textContent, /the shelf/)
  assert.equal(pools[0].querySelector('.print-pool-gate'), null) // no gate → no gate span
  assert.match(pools[1].textContent, /the vault — found by Perception/) // skill shown, no " DC"
  assert.doesNotMatch(pools[1].textContent, /DC/)
  assert.match(pools[2].textContent, /found by Skill DC 20/) // dc-only → skill placeholder + DC
})

test('EncounterPrintSheet skips blank in-progress rows (renders nothing for them)', () => {
  const enc = {
    ...baseEnc,
    content: [
      { id: 'm', type: 'monster', monster: {} },                 // no ref
      { id: 't', type: 'treasure', treasure: {} },               // no item
      { id: 's', type: 'skill_check', skill_check: {} },         // no skill/dc
      { id: 'p', type: 'pool', pool: { name: '', gate: null } }, // bare default pool
      { id: 'x', type: 'xp_award', xp_award: { amount: 0 } },    // no amount
      { id: 'r', type: 'reward', reward: { kind: 'information', label: '' } }, // no label/desc
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.queryByTestId('print-monster'), null)
  assert.equal(screen.queryByTestId('print-treasure-item'), null)
  assert.equal(screen.queryByTestId('print-skill-check'), null)
  assert.equal(screen.queryByTestId('print-pool'), null)
  assert.equal(screen.queryByTestId('print-reward'), null)
})

test('EncounterPrintSheet renders content in the GM’s list order (not regrouped by category)', () => {
  const enc = {
    ...baseEnc,
    content: [
      { id: 'b1', type: 'box_text', markdown: { body: 'FIRST read-aloud' } },
      { id: 's1', type: 'skill_check', skill_check: { skill: 'Perception', dc: 15 } },
      { id: 'b2', type: 'markdown', markdown: { body: 'LAST note' } },
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const text = document.body.textContent
  assert.ok(text.indexOf('FIRST read-aloud') < text.indexOf('Perception DC 15'), 'prose before check')
  assert.ok(text.indexOf('Perception DC 15') < text.indexOf('LAST note'), 'check before later prose')
})

test('EncounterPrintSheet prints an image item with its caption, and skips one not picked yet', () => {
  const enc = {
    ...baseEnc,
    content: [
      { id: 'i1', type: 'image', image: { key: 'k', url: '/maps/g/encounters/e/a.png', caption: 'The altar', alt: 'an altar' } },
      { id: 'i2', type: 'image', image: { key: '', caption: 'unpicked' } },
    ],
  }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.getAllByTestId('print-image').length, 1)
  assert.equal(screen.getByAltText('an altar').getAttribute('src'), '/maps/g/encounters/e/a.png')
  assert.match(document.body.textContent, /The altar/)
  assert.doesNotMatch(document.body.textContent, /unpicked/)
})

test('gql1.7: custom hazards and afflictions print from their ref.json, without fetching', async () => {
  const { pfsrd2 } = await import('../api/pfsrd2.js')
  const real = pfsrd2.entryFull
  const fetched = []
  pfsrd2.entryFull = async (id) => (fetched.push(id), {})
  try {
    const enc = {
      ...baseEnc,
      hazards: [
        { ref: { json: { name: 'Rigged Floor', hazard: { name: 'Rigged Floor', level: 3, description: 'Loose boards.' } } }, count: 2 },
        { ref: { json: { hazard: { level: 1 } } }, count: 1 },
      ],
      afflictions: [
        { ref: { json: { name: 'Bog Rot', affliction: { name: 'Bog Rot', affliction_type: 'disease', level: 2, stages: [{ name: 'Stage 1', effect: 'sickened 1', duration: '1 day' }] } } }, count: 1 },
        { ref: { json: { affliction: { affliction_type: 'curse', level: 1 } } }, count: 1 },
      ],
    }
    render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
    const hz = screen.getAllByTestId('print-hazard')
    assert.equal(hz[0].querySelector('h3').textContent, 'Rigged Floor\u00a0(2) — HAZARD 3, complexity unknown')
    assert.match(hz[0].textContent, /Loose boards\./)
    assert.equal(hz[1].querySelector('h3').textContent, 'Custom hazard — HAZARD 1, complexity unknown')
    const af = screen.getAllByTestId('print-affliction')
    assert.equal(af[0].querySelector('h3').textContent, 'Bog Rot — Disease 2')
    assert.match(af[0].textContent, /sickened 1/)
    assert.equal(af[1].querySelector('h3').textContent, 'Custom affliction — Curse 1')
    assert.deepEqual(fetched, [])
  } finally {
    pfsrd2.entryFull = real
  }
})

test('3qik: the print heading says the threat is a minimum; a replaced fight leaves no hazards out', () => {
  const enc = { ...baseEnc, content: [{ id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Ice', hazard: { level: 0 } } }, count: 1, complexity: 'simple' } }] }
  const sheet = (over) => <EncounterPrintSheet enc={enc} budget={{ ...budget, xp: 60, totalXp: 60, threat: 'low', threatMin: true, unrated: 2, totalUnrated: 2, ...over }} effectiveParty={effectiveParty} onClose={noop} />
  const { rerender } = render(sheet())
  assert.equal(screen.getByTestId('print-difficulty').textContent, 'Low or higher, party level 1')
  const meta = () => document.querySelector('.print-meta').textContent
  assert.match(meta(), /60 XP \+ 2 hazards of unknown complexity/)
  assert.equal(screen.getByTestId('print-hazard').querySelector('h3').textContent, 'Ice — HAZARD 0') // picked: no suffix
  rerender(sheet({ totalUnrated: 0 }))
  assert.doesNotMatch(meta(), /unknown complexity/)
})

test('0gok: a hazard room prints its type and its threat', () => {
  const enc = { ...baseEnc, room_type: 'hazard', content: [{ id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Pit', hazard: { name: 'Pit', level: 1 } } }, count: 1 } }] }
  render(<EncounterPrintSheet enc={enc} budget={{ ...budget, roomType: 'hazard' }} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.getByTestId('print-difficulty').textContent, 'Hazard room · Moderate, party level 1')
})

test('hvag7: a hazard or affliction names its rules as buttons on screen, and as text on the print sheet', async () => {
  const { default: HazardView } = await import('./HazardView.jsx')
  const { default: AfflictionView } = await import('./AfflictionView.jsx')
  const links = [{ type: 'link', name: 'clumsy', 'game-obj': 'Conditions', aonid: 7 }]
  const hazard = { name: 'Rigged Floor', hazard: { name: 'Rigged Floor', level: 3, description: 'You are clumsy.', links } }
  const affliction = { name: 'Bog Rot', affliction: { name: 'Bog Rot', affliction_type: 'disease', level: 2, description: 'You are clumsy.', links } }
  for (const view of [<HazardView gameId="" json={hazard} />, <AfflictionView gameId="" json={affliction} />]) {
    const { unmount } = render(view)
    assert.ok(screen.getByRole('button', { name: 'clumsy' }))
    unmount()
  }
  const enc = { ...baseEnc, hazards: [{ ref: { json: hazard }, count: 1 }], afflictions: [{ ref: { json: affliction }, count: 1 }] }
  render(<EncounterPrintSheet enc={enc} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(document.body.textContent.match(/You are clumsy\./g).length, 2)
  assert.equal(document.querySelector('.Monster__link'), null)
})

test('7evuv: printing marks an entry too tall to keep on one page, and no other', () => {
  const hazard = (name) => ({ ref: { json: { hazard: { name, level: 1 } } }, count: 1 })
  render(<EncounterPrintSheet enc={{ ...baseEnc, hazards: [hazard('Short'), hazard('Tall'), hazard('Short on a phone')] }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const rows = screen.getAllByTestId('print-hazard')
  const sizes = [[704, 700], [704, 1999], [358, 1200]]
  rows.forEach((row, i) => {
    Object.defineProperty(row, 'offsetWidth', { value: sizes[i][0] })
    Object.defineProperty(row, 'offsetHeight', { value: sizes[i][1] })
  })
  window.dispatchEvent(new window.Event('beforeprint'))
  assert.deepEqual(rows.map((row) => row.classList.contains('print-entry--long')), [false, true, false])
  cleanup()
  render(<EncounterPrintSheet enc={{ ...baseEnc, content: [{ id: 's', type: 'subsystem', subsystem: { name: 'A long chase' } }] }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const chase = screen.getByTestId('print-subsystem')
  Object.defineProperty(chase, 'offsetWidth', { value: 704 })
  Object.defineProperty(chase, 'offsetHeight', { value: 1999 })
  window.dispatchEvent(new window.Event('beforeprint'))
  assert.ok(chase.classList.contains('print-entry--long'))
})

test('pugmq: a nicknamed creature’s heading also says what it is', () => {
  const owl = { ref: { game_id: 'M:1' }, count: 1 }
  const heading = (monster, names = { 'M:1': { name: 'Owlbear' } }) => {
    cleanup()
    render(<EncounterPrintSheet enc={{ ...baseEnc, content: [{ id: 'c1', type: 'monster', monster }] }} budget={{ ...budget, entryOf: (id) => names[id] || null }} effectiveParty={effectiveParty} onClose={noop} />)
    return screen.getByTestId('print-monster').querySelector('h3').textContent.replace(/\u00a0/g, ' ')
  }
  assert.equal(heading({ ...owl, nickname: 'Old Hooter' }), 'Old Hooter (Owlbear)')
  assert.equal(heading({ ...owl, nickname: 'Old Hooter', count: 2, adjustment: 'elite' }), 'Old Hooter (Elite Owlbear) (2)')
  assert.equal(heading(owl), 'Owlbear')
  assert.equal(heading({ ...owl, nickname: ' Owlbear ' }), 'Owlbear')
  assert.equal(heading({ ...owl, nickname: 'Old Hooter' }, {}), 'Old Hooter') // not loaded yet: no game id on paper
})

test('pugmq: a creature made from scratch prints, with its own name under a nickname', async () => {
  const json = { name: 'Bog Thing', type: 'creature', stat_block: { name: 'Bog Thing', creature_type: { level: 3 } } }
  const show = (monster) => { cleanup(); render(<EncounterPrintSheet enc={{ ...baseEnc, content: [{ id: 'c1', type: 'monster', monster }] }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />) }
  show({ ref: { json }, count: 1, nickname: 'Muckjaw' })
  assert.equal(screen.getByTestId('print-monster').querySelector('h3').textContent, 'Muckjaw (Bog Thing) — CREATURE 3')
  await waitFor(() => assert.ok(screen.getByTestId('print-monster').querySelector('.Monster')))
  show({ ref: { json: { stat_block: {} } }, count: 1, nickname: 'Muckjaw' })
  assert.equal(screen.getByTestId('print-monster').querySelector('h3').textContent, 'Muckjaw')
  show({ ref: { json: { stat_block: {} } }, count: 1 })
  assert.equal(screen.getByTestId('print-monster').querySelector('h3').textContent, 'Custom creature')
  show({ ref: { json: { name: 'Y' } }, count: 1 }) // no stat block: skipped, as it would crash the sheet
  assert.equal(screen.queryByTestId('print-monster'), null)
})

test('pugtw: a random table prints its rows, then each creature’s block once', () => {
  const names = { 'M:1': { name: 'Owlbear' }, 'M:2': { name: 'Goblin Warrior' }, 'I:1': { name: 'Healing Potion' } }
  const m = (game_id, more) => ({ monster: { ref: { game_id }, count: 1, adjustment: 'none', nickname: '', loadout: [], ...more } })
  const rows = [
    { min: 1, max: 2, text: 'Something howls.', ...m('M:1', { count: 2 }) },
    { min: 3, max: 3, ...m('M:1') },
    { min: 4, max: 4, ...m('M:1', { adjustment: 'elite' }) },
    { min: 5, max: 5, ...m('M:2', { count: 3 }) },
    { min: 6, max: 6, treasure: { ref: { game_id: 'I:1' }, qty: 2 } },
    { min: 7, max: 7, text: '' },
    { min: 8, max: 8, text: 'Nothing.' },
  ]
  const content = [
    { id: 't', type: 'table', table: { name: 'Night sounds', die: 'd8', rows } },
    { id: 'c', type: 'monster', ...m('M:2') }, // on the sheet already, though further down
    { id: 'u', type: 'table', table: { die: 'd%', rows: [{ min: 1, max: 5, ...m('M:1') }] } },
  ]
  render(<EncounterPrintSheet enc={{ ...baseEnc, content }} budget={{ ...budget, entryOf: (id) => names[id] || null }} effectiveParty={effectiveParty} onClose={noop} />)
  const text = (e) => e.textContent.replace(/\u00a0/g, ' ')
  const [one, two] = screen.getAllByTestId('print-table')
  assert.equal(text(one.querySelector('h2')), 'Night sounds')
  assert.deepEqual([...one.querySelectorAll('tr')].map((tr) => [...tr.children].map(text)), [
    ['d8', 'Result'],
    ['1–2', 'Something howls. Owlbear (2)'],
    ['3', 'Owlbear'],
    ['4', 'Elite Owlbear'],
    ['5', 'Goblin Warrior (3)'],
    ['6', '2 × Healing Potion'],
    ['8', 'Nothing.'],
  ])
  assert.match(text(two), /^Unnamed table.*01–05Owlbear$/)
  assert.deepEqual(screen.getAllByTestId('print-monster').map((e) => text(e.querySelector('h3'))), ['Owlbear · from Night sounds', 'Elite Owlbear · from Night sounds', 'Goblin Warrior'])
})

// xmjp2: a type the sheet doesn't know vanishes from it, so a new one must be added here too.
test('xmjp2: every type of content row reaches the paper', () => {
  const ref = { game_id: 'X:1' }
  const rows = {
    object: { object: { name: 'Zq' } },
    clue: { clue: { name: 'Zq' } },
    table: { table: { name: 'Zq', rows: [{ min: 1, max: 1, text: 'Wind' }] } },
    subsystem: { subsystem: { name: 'Zq' } },
    markdown: { markdown: { title: 'Zq' } },
    box_text: { markdown: { title: 'Zq' } },
    image: { image: { url: '/x.png', caption: 'Zq' } },
    monster: { monster: { ref, nickname: 'Zq' } },
    hazard: { monster: { ref, nickname: 'Zq' } },
    affliction: { monster: { ref } },
    skill_check: { skill_check: { skill: 'Zq', dc: 10 } },
    pool: { pool: { name: 'Zq' } },
    treasure: { treasure: { ref } },
    coin: { coin: { gp: 7 } },
    xp_award: { xp_award: { amount: 7, reason: 'Zq' } },
    reward: { reward: { kind: 'other', label: 'Zq' } },
    resolution: { resolution: { name: 'Zq' } },
  }
  for (const type of Object.keys(CONTENT_TYPE_LABELS)) {
    render(<EncounterPrintSheet enc={{ ...baseEnc, content: [{ id: 'c', type, ...rows[type] }] }} budget={{ ...budget, entryOf: () => ({ name: 'Zq' }) }} effectiveParty={effectiveParty} onClose={noop} />)
    assert.match(document.querySelector('.print-page').textContent, /Zq|7 gp/, type)
    cleanup()
  }
})

test('xmjp2: a chase prints its checks and thresholds with no tally; a clue and a resolution print whole', () => {
  const content = [
    { id: 's', type: 'subsystem', subsystem: { name: 'Chasing Phinick', kind: 'chase', text: 'Three rounds.', degrees: { success: 1, failure: 0 }, obstacles: [{ name: 'Crowded market', points: 2, checks: [{ skill: 'Acrobatics', dc: 18 }, { skill: 'Society', dc: 16 }] }], thresholds: [{ points: 6, text: 'Caught.' }, { points: 0, text: 'He is gone.' }] } },
    { id: 'k', type: 'clue', clue: { name: 'Ralso’s journal', text: 'Names the ferryman.', check: { skill: 'Perception', dc: 18 }, after: ['e2'] } },
    { id: 'r', type: 'resolution', resolution: { name: 'Talked down', note: 'Diplomacy DC 20.', replaces_combat_xp: true } },
  ]
  render(<EncounterPrintSheet enc={{ ...baseEnc, id: 'e1', content }} siblings={[{ id: 'e2', name: 'The Dock' }]} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  const chase = screen.getByTestId('print-subsystem')
  assert.equal(chase.querySelector('h3').textContent, 'Chasing Phinick — CHASE')
  assert.match(chase.textContent.replaceAll('\n', ''), /Three rounds\..*Success \+1 · Failure 0.*Crowded market \(2 points\): Acrobatics DC 18 or Society DC 16.*0He is gone\.6Caught\./)
  assert.equal(chase.querySelector('input, button, .rolled'), null)
  assert.equal(screen.getByTestId('print-clue').textContent.trim(), 'Ralso’s journal — CLUEPerception DC 18 · needs The Dock firstNames the ferryman.')
  assert.equal(screen.getByTestId('print-resolution').textContent.replaceAll('\n', ''), 'Talked down — RESOLUTIONDiplomacy DC 20.Its awards replace the combat XP.')
})

test('h972h: a run’s sheet says what was rolled under the table; a module’s doesn’t', () => {
  const rows = [{ min: 1, max: 3, text: 'Goblins.', monster: { ref: { json: { name: 'Goblin' } }, count: 4 } }, { min: 4, max: 4, monster: { ref: { json: { name: 'Ogre' } }, count: 2 } }, { min: 5, max: 5, text: '' }]
  const enc = { ...baseEnc, content: [{ id: 't', type: 'table', table: { name: 'Woods', die: 'd8', rows } }] }
  const sheet = (e) => render(<EncounterPrintSheet enc={e} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  sheet(enc)
  assert.equal(screen.queryByTestId('print-rolls'), null)
  cleanup()
  sheet({ ...enc, rolled: { t: [2, 4, 5, 8, 1].map((value, i) => ({ id: `r${i}`, value })) } })
  assert.deepEqual([...screen.getByTestId('print-rolls').children].map((e) => e.textContent.replace(/\u00a0/g, ' ')), [
    'Rolled 1–3: Goblins.', 'Rolled 4: Ogre (2)', 'Rolled 5', 'Rolled 8: no row covers it.', 'Rolled 1–3: Goblins.',
  ])
})

test('pugtw: two creatures with the same gear share a block, and a table with no rows prints nothing', () => {
  const armed = (_key, qty = 1) => ({ ref: { game_id: 'M:1' }, count: 1, loadout: [{ _key, ref: { game_id: 'I:1' }, qty }] })
  const content = [
    { id: 'c', type: 'monster', monster: armed('a') },
    { id: 't', type: 'table', table: { name: 'Patrols', rows: [{ min: 1, max: 1, monster: armed('b') }, { min: 2, max: 2, monster: armed('c', 2) }] } },
    { id: 'n', type: 'table', table: { name: 'Empty', rows: null } },
  ]
  render(<EncounterPrintSheet enc={{ ...baseEnc, content }} budget={{ ...budget, entryOf: () => ({ name: 'Guard' }) }} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.getAllByTestId('print-table').length, 1)
  assert.equal(screen.getAllByTestId('print-monster').length, 2) // the one on the sheet, and the one with two of the item
})

test('7xeg7: a reward earned only under an outcome says which; the rest say nothing', () => {
  const content = [
    { id: 'r', type: 'resolution', resolution: { name: 'Talked down' } },
    { id: 't', type: 'treasure', if_resolved: ['r'], treasure: { ref: { json: { name: 'Ring' } }, custom: true, qty: 1 } },
    { id: 'c', type: 'coin', if_resolved: ['fought', 'r'], coin: { gp: 5 } },
    { id: 'x', type: 'xp_award', if_resolved: ['r'], xp_award: { amount: 40, reason: 'Peace' } },
    { id: 'w', type: 'reward', if_resolved: ['gone'], reward: { kind: 'ally', label: 'Safe passage' } },
    { id: 'd', type: 'coin', if_resolved: [], coin: { sp: 2 } },
  ]
  render(<EncounterPrintSheet enc={{ ...baseEnc, content }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.match(screen.getByTestId('print-treasure-item').textContent, / · if Talked down$/)
  assert.deepEqual(screen.getAllByTestId('print-coin').map((e) => e.textContent), ['Coin: 5 gp · if Fought or Talked down', 'Coin: 2 sp'])
  assert.equal(document.querySelector('.print-xp').textContent, '40 XP — Peace · if Talked down')
  assert.match(screen.getByTestId('print-reward').querySelector('h3').textContent, /Safe passage · if an outcome$/)

  cleanup()
  const variants = [{ id: 'v1', name: 'Day' }, { id: 'v2', name: 'Night' }]
  const tagged = content.map((c) => (c.id === 'r' ? { ...c, only_in: ['v2'] } : c))
  render(<EncounterPrintSheet enc={{ ...baseEnc, variants, variant: 'v1', content: tagged }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(document.querySelector('.print-xp').textContent, '40 XP — Peace · if Talked down') // another variant's outcome, which is on the sheet too

  cleanup()
  const fought = [{ id: 'c', type: 'coin', if_resolved: ['fought'], coin: { gp: 5 } }, { id: 'x', type: 'xp_award', xp_award: { amount: 30 } }] // its last resolution was deleted
  render(<EncounterPrintSheet enc={{ ...baseEnc, content: fought }} budget={budget} effectiveParty={effectiveParty} onClose={noop} />)
  assert.equal(screen.getByTestId('print-coin').textContent, 'Coin: 5 gp')
  assert.equal(document.querySelector('.print-xp').textContent, '30 XP') // no reason, no dash
})

test('on0km: a row whose entry isn’t there prints its name and why, never an id', async () => {
  const shared = { servant: 'Unseen Servant', spikes: 'Wheel Spikes' }
  const type = { servant: 'spells', spikes: 'weapons' }
  const post = async () => ({ ok: true, json: async () => Object.entries(shared).map(([game_id, name]) => ({ game_id, entry_id: null, candidates: [{ entry_id: '1', type: type[game_id], name }, { entry_id: '2', type: type[game_id], name }] })) })
  const row = (type, game_id, more) => ({ id: type + game_id, type, monster: { ref: { game_id }, count: 3, ...more } })
  const content = [row('monster', 'servant', { adjustment: 'none', loadout: [] }), row('hazard', 'servant'), row('affliction', 'servant'), { id: 't', type: 'treasure', treasure: { ref: { game_id: 'spikes' }, qty: 2 } },
    { id: 'tb', type: 'table', table: { name: 'Finds', die: 'd4', rows: [{ id: 'r', min: 1, max: 4, treasure: { ref: { game_id: 'spikes' }, qty: 1 } }] } }, row('hazard', 'missing')]
  await fillEntryIds({ content: content.slice(0, 5) }, { post })
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url) => (/missing/.test(url) ? new Response('{"error":"not found"}', { status: 404 }) : new Response('{"error":"several entries share this id","candidates":[]}', { status: 409 }))
  try {
    render(<EncounterPrintSheet enc={{ ...baseEnc, content }} budget={{ ...budget, entryOf: () => null }} effectiveParty={effectiveParty} onClose={noop} />)
    const why = 'Could not load Unseen Servant: it matches more than one entry in the rules, so we can’t tell which one this is.'
    await waitFor(() => assert.equal(screen.getAllByText(why).length, 3))
    await screen.findByText('Could not load hazard: not found')
    for (const kind of ['monster', 'hazard', 'affliction']) assert.match(screen.getAllByTestId(`print-${kind}`)[0].querySelector('h3').textContent, /^Unseen Servant\u00a0\(3\)/)
    assert.match(screen.getAllByTestId('print-hazard')[1].querySelector('h3').textContent, /^Hazard \(not loaded\)/)
    assert.match(screen.getByTestId('print-treasure-item').textContent, /^2 × Wheel Spikes.*Could not load Wheel Spikes: it matches/)
    assert.doesNotMatch(document.querySelector('.print-sheet').textContent, /servant|spikes|missing|share this id/)
  } finally {
    globalThis.fetch = realFetch
    forgetEntryIds()
  }
})

test('on0km: a row that is only loading says nothing went wrong; a nickname stands alone', async () => {
  const warn = console.warn
  console.warn = () => {}
  await fillEntryIds({ treasure: [{ ref: { game_id: 'slow' } }] }, { post: async () => ({ ok: false, status: 503 }) })
  const realFetch = globalThis.fetch
  globalThis.fetch = () => new Promise(() => {})
  const content = [{ id: 't', type: 'treasure', treasure: { ref: { game_id: 'slow' }, qty: 1 } }, { id: 'm', type: 'monster', monster: { ref: { game_id: 'slow' }, count: 1, nickname: 'Bob', loadout: [] } }]
  const sheet = (failed) => <EncounterPrintSheet enc={{ ...baseEnc, content }} budget={{ ...budget, entryOf: () => null, failedOf: () => failed }} effectiveParty={effectiveParty} onClose={noop} />
  try {
    const { rerender } = render(sheet(false))
    assert.equal(screen.getByTestId('print-treasure-item').textContent, 'Item (not loaded)')
    assert.equal(screen.getByTestId('print-monster').querySelector('h3').textContent, 'Bob')
    rerender(sheet(true))
    assert.match(screen.getByTestId('print-treasure-item').textContent, /the rules didn’t answer/)
  } finally {
    globalThis.fetch = realFetch
    console.warn = warn
    forgetEntryIds()
  }
})
