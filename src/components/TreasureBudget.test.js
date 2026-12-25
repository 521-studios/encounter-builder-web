import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup } from '@testing-library/react'
import TreasureBudget from './TreasureBudget.jsx'

afterEach(() => cleanup())

// A severe-band budget at party level 5 / 4 PCs → Table 5-3 target = 200 gp.
const budget = (over) => ({
  cp: 0, xp: 120, threat: 'severe', loading: false,
  unpricedCount: 0, unknownCount: 0, failedCount: 0, onRetry: () => {}, ...over,
})

test('TreasureBudget marks loot OVER the Table 5-3 target (✓)', () => {
  render(<TreasureBudget budget={budget({ cp: 25000 })} partyLevel={5} partySize={4} />)
  assert.equal(screen.getByTestId('encounter-threat').textContent, 'Severe')
  assert.equal(screen.getByTestId('treasure-value').textContent, '250 gp')
  assert.match(screen.getByTestId('treasure-delta').textContent, /over the Severe target/)
  assert.match(document.querySelector('td[data-band="severe"]').textContent, /✓/)
})

test('TreasureBudget marks a complete value UNDER target (▲)', () => {
  render(<TreasureBudget budget={budget({ cp: 1000 })} partyLevel={5} partySize={4} />)
  assert.match(screen.getByTestId('treasure-delta').textContent, /under the Severe target/)
  assert.match(document.querySelector('td[data-band="severe"]').textContent, /▲/)
})

test('TreasureBudget flags a floor when a line is unpriced and never claims "under"', () => {
  render(<TreasureBudget budget={budget({ cp: 1000, unpricedCount: 1 })} partyLevel={5} partySize={4} />)
  assert.match(screen.getByTestId('treasure-value').parentElement.textContent, /\(floor\)/)
  assert.match(screen.getByTestId('treasure-delta').textContent, /not yet met/) // never "under" on a floor
  assert.match(screen.getByTestId('budget-flags').textContent, /not valued/)
})

test('TreasureBudget shows the canonical 4-PC band + normalized XP when the table is not 4 PCs', () => {
  // A1 scenario: 60 XP reads Trivial for a 6-PC table but Low at the 4-PC book standard.
  render(
    <TreasureBudget
      budget={budget({ xp: 60, threat: 'trivial', canonical: { threat: 'low' }, xpPer4: 40 })}
      partyLevel={1}
      partySize={6}
    />,
  )
  assert.equal(screen.getByTestId('encounter-threat').textContent, 'Trivial') // as-configured (6 PCs)
  const canon = screen.getByTestId('budget-canonical')
  assert.match(canon.textContent, /At 4 PCs \(book standard\)/)
  assert.equal(screen.getByTestId('canonical-threat').textContent, 'Low') // book-standard difficulty band
  assert.match(canon.textContent, /~40 XP award/) // party-size–normalized award (distinct from the band)
  assert.doesNotMatch(canon.textContent, /\(floor\)/) // complete → not a floor
})

test('TreasureBudget marks the canonical band a minimum when monster XP is incomplete', () => {
  // An unreadable monster level floors the XP → the canonical band could understate,
  // so the lens must say so rather than present it as authoritative "book standard".
  render(
    <TreasureBudget
      budget={budget({ xp: 60, threat: 'trivial', threatMin: true, canonical: { threat: 'low', threatMin: true }, xpPer4: 40, unknownCount: 1 })}
      partyLevel={1}
      partySize={6}
    />,
  )
  assert.match(screen.getByTestId('budget-canonical').textContent, /difficulty Low or higher ·/)
})

test('TreasureBudget marks the canonical band a floor while entries load', () => {
  render(<TreasureBudget budget={budget({ xp: 60, threat: 'trivial', canonical: { threat: 'low' }, xpPer4: 40, loading: true })} partyLevel={1} partySize={6} />)
  assert.match(screen.getByTestId('budget-canonical').textContent, /Low \(floor\)/)
})

test('TreasureBudget hides the canonical lens when the table IS 4 PCs (no redundancy)', () => {
  render(
    <TreasureBudget
      budget={budget({ xp: 60, threat: 'trivial', canonical: { threat: 'trivial' }, xpPer4: 60 })}
      partyLevel={1}
      partySize={4}
    />,
  )
  assert.equal(screen.queryByTestId('budget-canonical'), null)
})

test('TreasureBudget surfaces non-combat awards as advancement XP without moving the band', () => {
  // Combat XP 120 → Severe; a 30 XP non-combat award reads as advancement, not a bump.
  render(<TreasureBudget budget={budget({ awardXp: 30, totalXp: 150 })} partyLevel={5} partySize={4} />)
  assert.equal(screen.getByTestId('encounter-threat').textContent, 'Severe') // band still from combat XP
  assert.equal(screen.getByTestId('award-xp').textContent, ' + 30 non-combat = 150 XP total')
})

test('TreasureBudget hides the award line when there are no awards (default awardXp 0)', () => {
  render(<TreasureBudget budget={budget()} partyLevel={5} partySize={4} />)
  assert.equal(screen.queryByTestId('award-xp'), null)
})

test('TreasureBudget: a non-combat room shows its type, hides the band/target/chart', () => {
  render(
    <TreasureBudget
      budget={budget({ roomType: 'knowledge', threat: null, cp: 5000, xp: 0, awardXp: 40, totalXp: 40 })}
      partyLevel={5}
      partySize={4}
    />,
  )
  assert.equal(screen.getByTestId('room-type').textContent, 'Knowledge')
  assert.equal(screen.queryByTestId('encounter-threat'), null) // no difficulty band
  assert.equal(screen.queryByTestId('treasure-delta'), null) // no target comparison
  assert.equal(document.querySelector('.treasure-chart'), null) // no Table 5-3 chart
  assert.equal(screen.getByTestId('treasure-value').textContent, '50 gp') // loot still shown
})

test('TreasureBudget surfaces a load failure with Retry', () => {
  render(<TreasureBudget budget={budget({ cp: 1000, failedCount: 2 })} partyLevel={5} partySize={4} />)
  assert.match(screen.getByTestId('budget-error').textContent, /failed to load/)
  assert.ok(screen.getByRole('button', { name: /Retry/ }))
})

// p0rv: a Combat room with nothing to fight shows no difficulty band (matches the badge).
test('TreasureBudget drops the difficulty for a Combat room with no challenges', () => {
  render(<TreasureBudget budget={budget({ cp: 0, xp: 0 })} partyLevel={5} partySize={4} hasChallenges={false} />)
  assert.equal(screen.queryByTestId('encounter-threat'), null)
  assert.equal(screen.getByTestId('room-type').textContent, 'Combat')
})

test('3qik: a minimum band says so, with no over/under against its target', () => {
  render(<TreasureBudget budget={budget({ xp: 60, threat: 'low', threatMin: true, unrated: 2, cp: 99900 })} partyLevel={1} partySize={4} />)
  assert.equal(screen.getByTestId('encounter-threat').textContent, 'Low or higher')
  assert.match(document.querySelector('.budget-summary').textContent, /\(60 XP \+ 2 hazards of unknown complexity\)/)
  assert.equal(screen.queryByTestId('treasure-delta'), null)
  assert.doesNotMatch(document.querySelector('td[data-band="low"]').textContent, /[✓▲]/)
  assert.match(screen.getByTestId('budget-flags').textContent, /2 hazards have no complexity/)
  assert.doesNotMatch(screen.getByTestId('budget-flags').textContent, /readable level/)
})

test('3qik: nothing but unknown hazards reads "Threat unknown", never Trivial', () => {
  render(<TreasureBudget budget={budget({ xp: 0, threat: 'trivial', threatUnknown: true, unrated: 1 })} partyLevel={1} partySize={4} />)
  assert.equal(screen.getByTestId('encounter-threat').textContent, 'Threat unknown')
  assert.doesNotMatch(document.body.textContent, /Trivial/)
})

test('3qik: a non-combat room says which hazards its XP leaves out', () => {
  const room = (over) => <TreasureBudget budget={budget({ roomType: 'exploration', xp: 0, threat: 'trivial', threatUnknown: true, unrated: 1, ...over })} partyLevel={1} partySize={4} />
  const { rerender } = render(room({ totalUnrated: 1 }))
  assert.match(document.querySelector('.budget-summary').textContent, /\(0 XP \+ 1 hazard of unknown complexity\)/)
  rerender(room({ totalUnrated: 0 })) // a resolution replaced the fight's XP
  assert.doesNotMatch(document.querySelector('.budget-summary').textContent, /unknown complexity/)
})
