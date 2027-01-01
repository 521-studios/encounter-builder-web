import { CreatureSearch } from '@521studios/pfsrd2-display'
import { useEditionSearch } from '../edition.js'
import { pfsrd2 } from '../api/pfsrd2.js'
import { idsOf } from '../ids.js'
import { gameIdOf, lineEntry, isCustomRef, customBlockEmpty } from '../model.js'
import CustomBlockEditor, { WriteOwn } from './CustomBlockEditor.jsx'
import HazardView from './HazardView.jsx'
import RemoveButton from './RemoveButton.jsx'
import CreatureCard, { pendingTitle, EntryPending } from './CreatureCard.jsx'
import { citation } from '../creatureHeader.js'
import { hazardComplexity } from '../budget.js'

// One hazard row — the encounter's SEPARATE "add hazard" slot (not the monster
// search). Before a hazard is chosen, a pfsrd2 search over hazards + weather hazards
// fills the ref (seeding the nickname). Once chosen it reads like a hazard header —
// name (+count for e.g. 2 Web Lurker Nooses) and HAZARD level — over count / stat
// block / remove. Reuses the library CreatureSearch (a generic typeahead) pointed at
// the hazard search, and HazardView for the stat block.
export default function HazardLine({ hazard, entryOf, entryFailed, onRetry, disabled, onChange, onRemove }) {
  const search = useEditionSearch(pfsrd2.suggestHazards) // fe1z: the module's edition first
  const set = (fields) => onChange({ ...hazard, ...fields })
  const gameId = gameIdOf(hazard)

  if (!gameId && !hazard.ref?.json) {
    return (
      <div className="line hazard-line">
        {disabled ? (
          <span className="picked grow muted">— no hazard</span>
        ) : (
          <div className="hazard-search grow">
            <CreatureSearch
              search={search}
              levelFilter
              // No nickname seed: a hazard is shown by its real name (entry.name), so
              // re-picking after "change" never carries a stale name forward.
              onSelect={(h) => set({ ref: idsOf(h) })}
              placeholder="search a hazard…"
            />
            <WriteOwn kind="hazard" onPick={(ref) => set({ ref })} />
          </div>
        )}
        {!disabled && (
          <RemoveButton label="hazard" onRemove={onRemove} />
        )}
      </div>
    )
  }

  const entry = lineEntry(hazard, entryOf)
  const custom = isCustomRef(hazard.ref)
  const bookName = entry?.name || ''
  const failed = entry == null && Boolean(entryFailed?.(gameId))
  // The full entry is flat under `hazard` (not stat_block); level lives there.
  const level = entry ? (entry.hazard || entry).level : undefined

  return (
    <CreatureCard
      entity={hazard}
      bookName={bookName}
      fallbackTitle={entry == null ? pendingTitle('hazard', failed) : gameId || 'custom hazard'}
      label="hazard"
      disabled={disabled}
      onChange={onChange}
      onRemove={onRemove}
      levelNode={
        level != null && (
          <span className="monster-header-level" data-testid="hazard-header-level">HAZARD {level}</span>
        )
      }
      lines={
        entry == null ? (
          <EntryPending gameId={gameId} what={hazard.nickname?.trim() || 'hazard'} failed={failed} onRetry={onRetry} onPick={disabled ? undefined : () => set({ ref: { game_id: '' } })} />
        ) : (
          citation(entry.sources) && <div className="monster-header-source">{citation(entry.sources)}</div>
        )
      }
      controls={
        // 3qik: asked only when the data doesn't say; a saved pick stays clearable once it does.
        entry != null && !custom && (hazard.complexity || !hazardComplexity(hazard, entryOf)) && (
          <label className="monster-count">
            complexity
            <select aria-label="hazard complexity" value={hazard.complexity || ''} onChange={(e) => set({ complexity: e.target.value || undefined })}>
              <option value="">Unknown</option>
              <option value="simple">Simple</option>
              <option value="complex">Complex</option>
            </select>
          </label>
        )
      }
      startOpen={custom && customBlockEmpty(hazard.ref.json, 'hazard')}
      statView={
        custom ? (
          <CustomBlockEditor kind="hazard" json={hazard.ref.json} disabled={disabled} onChange={(json) => set({ ref: { ...hazard.ref, json } })}>
            <HazardView json={hazard.ref.json} />
          </CustomBlockEditor>
        ) : (
          <HazardView gameId={gameId} />
        )
      }
    />
  )
}
