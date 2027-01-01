import { CreatureSearch } from '@521studios/pfsrd2-display'
import { useEditionSearch } from '../edition.js'
import { pfsrd2 } from '../api/pfsrd2.js'
import { idsOf } from '../ids.js'
import { gameIdOf, afflictionEntry, lineEntry, isCustomRef, customBlockEmpty } from '../model.js'
import CustomBlockEditor, { WriteOwn } from './CustomBlockEditor.jsx'
import AfflictionView from './AfflictionView.jsx'
import RemoveButton from './RemoveButton.jsx'
import CreatureCard, { pendingTitle, EntryPending } from './CreatureCard.jsx'
import { citation } from '../creatureHeader.js'

// One affliction row — the encounter's SEPARATE "add affliction" slot (its own thing,
// not the monster/hazard search). Before an affliction is chosen, a pfsrd2 search over
// curses + diseases fills the ref. Once chosen it reads like an affliction header —
// name (+count) and "Curse N" / "Disease N" (or a level_text like "Varies") — over
// count / stat block / remove. Reuses the library CreatureSearch and AfflictionView.
export default function AfflictionLine({ affliction, entryOf, entryFailed, onRetry, disabled, onChange, onRemove }) {
  const search = useEditionSearch(pfsrd2.suggestAfflictions) // fe1z: the module's edition first
  const set = (fields) => onChange({ ...affliction, ...fields })
  const gameId = gameIdOf(affliction)

  if (!gameId && !affliction.ref?.json) {
    return (
      <div className="line affliction-line">
        {disabled ? (
          <span className="picked grow muted">— no affliction</span>
        ) : (
          <div className="affliction-search grow">
            <CreatureSearch
              search={search}
              levelFilter
              onSelect={(a) => set({ ref: idsOf(a) })}
              placeholder="search a curse, disease or poison…"
            />
            <WriteOwn kind="affliction" onPick={(ref) => set({ ref })} />
          </div>
        )}
        {!disabled && (
          <RemoveButton label="affliction" onRemove={onRemove} />
        )}
      </div>
    )
  }

  const entry = afflictionEntry(lineEntry(affliction, entryOf))
  const custom = isCustomRef(affliction.ref)
  // The full entry is flat under `affliction` (a poison's is lifted there).
  const af = entry ? entry.affliction || entry : null
  const bookName = entry?.name || ''
  const failed = entry == null && Boolean(entryFailed?.(gameId))
  const kind = af ? capitalize(af.affliction_type || 'affliction') : null
  const levelLabel = af ? (af.level != null ? `${kind} ${af.level}` : af.level_text ? `${kind} ${af.level_text}` : kind) : null

  return (
    <CreatureCard
      entity={affliction}
      bookName={bookName}
      fallbackTitle={entry == null ? pendingTitle('affliction', failed) : gameId || 'custom affliction'}
      label="affliction"
      disabled={disabled}
      onChange={onChange}
      onRemove={onRemove}
      levelNode={
        levelLabel && (
          <span className="monster-header-level" data-testid="affliction-header-level">{levelLabel}</span>
        )
      }
      lines={
        entry == null ? (
          <EntryPending gameId={gameId} what={affliction.nickname?.trim() || 'affliction'} failed={failed} onRetry={onRetry} onPick={disabled ? undefined : () => set({ ref: { game_id: '' } })} />
        ) : (
          citation(entry.sources) && <div className="monster-header-source">{citation(entry.sources)}</div>
        )
      }
      startOpen={custom && customBlockEmpty(affliction.ref.json, 'affliction')}
      statView={
        custom ? (
          <CustomBlockEditor kind="affliction" json={affliction.ref.json} disabled={disabled} onChange={(json) => set({ ref: { ...affliction.ref, json } })}>
            <AfflictionView json={affliction.ref.json} />
          </CustomBlockEditor>
        ) : (
          <AfflictionView gameId={gameId} />
        )
      }
    />
  )
}

const capitalize = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s)
