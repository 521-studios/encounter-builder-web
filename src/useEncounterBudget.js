import { useEntries } from './useEntries.js'
import { treasureValueCp, encounterXp, hazardXp, afflictionXp, awardXp, xpUncounted, noXpRows, gameIdsInEncounter } from './budget.js'
import { threatOf, BASE_PARTY } from './pf2eRules.js'
import { contentMonsters, contentHazards, contentAfflictions, contentTreasure, contentCurrency, activeEncounter, combatXpReplaced, withRolls } from './model.js'

const tableRows = (enc) =>
  (enc?.content || []).flatMap((c) => (c.type === 'table' && c.table?.rows) || []).map((r) => (r.treasure ? { type: 'treasure', treasure: r.treasure } : { type: 'monster', monster: r.monster }))

// useEncounterBudget computes an encounter's treasure value (copper) + difficulty
// (XP → threat band) against a party level/size, fetching the referenced entries
// via the shared useEntries hook. Used by the difficulty badge on the title and
// the full budget panel, so the entries are fetched once. Incompleteness is
// reported as uniform counts (unpricedCount / unknownCount / failedCount).
export function useEncounterBudget(full, partyLevel, partySize) {
  // Entries for every row (other variants' rows still render); totals for the
  // active variant only (gql1.4).
  const ids = gameIdsInEncounter(full)
  // h9kj, pugtw: a table's creatures and items, for their headers and names. Fetched apart, because a row nobody
  // rolled counts towards no total, so one still loading or failed doesn't leave the budget incomplete.
  const tables = useEntries(gameIdsInEncounter({ content: tableRows(full) }).filter((g) => !ids.includes(g)))
  // After the tables: what's asked last goes first (039w7), and the room's own count.
  const { entryOf, failedOf, loading, failedCount, onRetry } = useEntries(ids)
  const encounter = activeEncounter(withRolls(full)) // ieyli: what a run rolled counts

  const { cp, unpriced } = treasureValueCp(contentTreasure(encounter), contentCurrency(encounter), entryOf)
  const { xp: mXp, unknown: mUnknown } = encounterXp(contentMonsters(encounter), partyLevel, entryOf)
  const { xp: hXp, unknown: hUnknown, unrated } = hazardXp(contentHazards(encounter), partyLevel, entryOf)
  const { xp: aXp, unknown: aUnknown } = afflictionXp(contentAfflictions(encounter), partyLevel, entryOf)
  const xp = mXp + hXp + aXp
  const unknown = [...mUnknown, ...hUnknown, ...aUnknown]
  // Not while entries load, or every badge would flicker through "or higher".
  const uncounted = !loading && xpUncounted(unknown, unrated)
  // Non-combat XP awards advance the party (added to the total XP the GM tracks)
  // but never shift the combat difficulty band or treasure budget above.
  const award = awardXp(encounter)

  // Canonical lens for comparing against a published module (whose printed band
  // assumes the 4-PC standard). TWO DISTINCT normalizations — the panel shows them
  // as separate metrics, not one figure:
  //   canonical — the same (size-independent) raw XP classified at 4-PC
  //     thresholds: this roster's difficulty BAND for a 4-PC party, directly
  //     comparable to a module's printed band. Roster-fixed.
  //   xpPer4 — the raw XP rescaled to a 4-PC budget ("4-PC-equivalent" award), the
  //     number GMs track by hand. A linear rescale (the band budget is instead
  //     additive per PC), so its own implied band roughly follows the as-configured
  //     band but diverges at the Low/Trivial edge — it's shown only as an XP figure,
  //     never re-classified into a band.
  // The two answer different questions and their implied bands can differ; only
  // shown when the table isn't already 4 PCs.
  const canonical = threatOf(xp, BASE_PARTY, uncounted)
  const xpPer4 = partySize ? Math.round((xp * BASE_PARTY) / partySize) : xp

  return {
    entryOf: (g) => entryOf(g) || tables.entryOf(g), // shared with the monster lines so each creature's entry is fetched once
    failedOf: (g) => failedOf(g) || tables.failedOf(g),
    cp,
    xp,
    awardXp: award,
    // Advancement XP: combat (0 when a ticked resolution replaces it, n4ol) + the
    // earned awards; the band above stays the fight's.
    totalXp: (combatXpReplaced(full) ? 0 : xp) + award,
    combatXpReplaced: combatXpReplaced(full),
    roomType: encounter.room_type || 'combat',
    // kjiv: rows the GM left out of XP (f3vv), so the badge can say why it differs from the book.
    noXpRows: noXpRows(encounter),
    ...threatOf(xp, partySize, uncounted), // threat, threatMin, threatUnknown
    canonical,
    unrated: loading ? 0 : unrated,
    totalUnrated: loading || combatXpReplaced(full) ? 0 : unrated, // the ones missing from totalXp
    xpPer4,
    loading,
    unpricedCount: unpriced.length,
    unknownCount: unknown.length,
    failedCount,
    onRetry: () => {
      onRetry()
      tables.onRetry()
    },
  }
}
