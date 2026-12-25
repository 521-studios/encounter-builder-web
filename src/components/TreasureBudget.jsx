import { formatGp } from '@521studios/pfsrd2-display'
import { treasureBudget, TREASURE_BANDS, BAND_LABELS, BASE_PARTY, bandLabel } from '../pf2eRules.js'
import { isCombatRoom, hasThreat, roomTypeLabel } from '../model.js'
import { xpText, noXpText } from '../budget.js'

// The encounter's treasure-vs-budget panel: presents the computed budget (from
// useEncounterBudget — treasure value + difficulty band) against the Table 5-3
// row for the effective party level, with the computed band highlighted and the
// loot marked over/under its target. Fetching lives in the hook so the difficulty
// badge on the title can share it.
export default function TreasureBudget({ budget, partyLevel, partySize, hasChallenges = true }) {
  const { cp, xp, awardXp = 0, totalXp = xp, combatXpReplaced = false, roomType = 'combat', threat, threatMin, threatUnknown, canonical, unrated = 0, totalUnrated = 0, noXpRows = 0, xpPer4, loading, unpricedCount, unknownCount, failedCount, onRetry } = budget

  // p0rv: a room with nothing to face has no difficulty (as the badge, egmm), nor does a
  // social/knowledge/… room: the panel shows its type + any loot/XP. A hazard or haunt
  // room has a difficulty but no treasure target (0gok), so no Table 5-3 chart.
  const rated = hasThreat(roomType) && hasChallenges
  const combat = isCombatRoom(roomType) && hasChallenges

  // The treasure total is a floor whenever some lines couldn't be valued (still
  // loading, a failed fetch, or a genuinely unpriceable derived/"Varies" item).
  const incomplete = loading || failedCount > 0 || unpricedCount > 0 || unknownCount > 0
  // null for a Trivial encounter; and a minimum band has only a minimum target, so no over/under (3qik)
  const target = threatMin || threatUnknown ? null : treasureBudget(partyLevel, threat, partySize)
  // "Over" is safe on a floor (true value ≥ the shown floor); "under" is only
  // knowable once the value is complete — so we never claim under on a floor.
  const meetsTarget = target != null && cp >= target * 100
  const knownUnder = target != null && !meetsTarget && !incomplete

  return (
    <section className="treasure-budget" data-testid="treasure-budget">
      <h3 className="budget-title">Budget — party level {partyLevel}, {partySize} PCs</h3>
      <p className="budget-summary">
        {rated ? (
          <>
            {!combat && `${roomTypeLabel(roomType)} room · `}Difficulty <strong data-testid="encounter-threat">{bandLabel(budget)}</strong>
            {' '}({xpText(xp, unrated)})
          </>
        ) : (
          <>
            Room <strong data-testid="room-type">{roomTypeLabel(roomType)}</strong>
            {totalXp > 0 || totalUnrated ? ` (${xpText(totalXp, totalUnrated)})` : ''}
          </>
        )}
        {rated && combatXpReplaced ? (
          <span data-testid="award-xp"> · resolved without the fight: {totalXp} XP instead</span>
        ) : (
          rated && awardXp > 0 && <span data-testid="award-xp"> + {awardXp} non-combat = {totalXp} XP total</span>
        )}
        {' · '}Treasure <strong data-testid="treasure-value">{formatGp(cp)}</strong>
        {incomplete && cp > 0 ? ' (floor)' : ''}
        {rated && !combat && <span data-testid="treasure-no-target"> (no target for {roomTypeLabel(roomType).toLowerCase()} rooms)</span>}
        {combat && target != null && (
          <span data-testid="treasure-delta">
            {' — '}
            {meetsTarget
              ? `${formatGp(cp - target * 100)} over the ${BAND_LABELS[threat]} target (${formatGp(target * 100)})`
              : knownUnder
                ? `${formatGp(target * 100 - cp)} under the ${BAND_LABELS[threat]} target (${formatGp(target * 100)})`
                : `${BAND_LABELS[threat]} target ${formatGp(target * 100)} not yet met (value is a floor)`}
          </span>
        )}
      </p>

      {/* Canonical lens (only when the table isn't the 4-PC standard). Two DIFFERENT
          normalizations, deliberately shown as distinct metrics (not one figure):
          the difficulty BAND is the same roster read at 4-PC thresholds — directly
          comparable to a module's printed band (e.g. a fight that's Trivial for your
          6 is a Low the book intended for 4); the XP AWARD is the raw XP rescaled to
          a 4-PC budget (difficulty-preserving), the number GMs track by hand. Their
          implied bands can differ — they answer different questions. */}
      {rated && partySize !== BASE_PARTY && (
        <p className="budget-canonical" data-testid="budget-canonical">
          At {BASE_PARTY} PCs (book standard): difficulty{' '}
          <strong data-testid="canonical-threat">{bandLabel(canonical)}</strong>
          {loading && xp > 0 ? ' (floor)' : ''}
          {' · '}~{xpPer4} XP award (party-size–normalized)
        </p>
      )}

      {combat && (
      <div className="chart-scroll">
        <table className="treasure-chart">
          <thead>
            <tr>
              <th scope="col">Level {partyLevel} target</th>
              {TREASURE_BANDS.map((b) => (
                <th key={b} scope="col" data-active={b === threat || undefined}>{BAND_LABELS[b]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">gp</th>
              {TREASURE_BANDS.map((b) => {
                const t = treasureBudget(partyLevel, b, partySize)
                const active = b === threat
                return (
                  <td
                    key={b}
                    className={active ? 'chart-band chart-band--active' : 'chart-band'}
                    data-band={b}
                    data-active={active || undefined}
                  >
                    {t}
                    {active && (meetsTarget ? ' ✓' : knownUnder ? ' ▲' : '')}
                  </td>
                )
              })}
            </tr>
          </tbody>
        </table>
      </div>
      )}

      {failedCount > 0 && (
        <p className="error budget-error" role="alert" data-testid="budget-error">
          {failedCount} entr{failedCount > 1 ? 'ies' : 'y'} failed to load — the budget may be incomplete.{' '}
          <button type="button" className="link" onClick={onRetry}>Retry</button>
        </p>
      )}
      {loading && <p className="muted">Loading entries…</p>}
      {(unpricedCount > 0 || unknownCount > 0 || unrated > 0 || noXpRows > 0) && (
        <p className="muted budget-flags" data-testid="budget-flags">
          {unpricedCount > 0 &&
            `${unpricedCount} treasure line${unpricedCount > 1 ? 's' : ''} not valued (runed/derived, “Varies”, or unloaded) — total is a floor. `}
          {unknownCount > 0 &&
            `${unknownCount} row${unknownCount > 1 ? 's have' : ' has'} no readable level (XP may be low). `}
          {unrated > 0 &&
            `${unrated} hazard${unrated > 1 ? 's have' : ' has'} no complexity in the rules data, so ${unrated > 1 ? 'their' : 'its'} XP isn’t counted. Pick Simple or Complex on the hazard. `}
          {noXpRows > 0 && `${noXpText(noXpRows)}.`}
        </p>
      )}
    </section>
  )
}
