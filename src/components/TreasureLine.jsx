import { useState } from 'react'
import { formatGp } from '@521studios/pfsrd2-display'
import { DEGREES, SALE_CLASSES, TREASURE_STATES, gameIdOf, customTreasureRef, isCustomTreasure, gpToCp, cpToGp } from '../model.js'
import { noItem } from '../itemQuery.js'
import BookItemSearch from './BookItemSearch.jsx'
import ItemComposeView from './ItemComposeView.jsx'
import RemoveButton from './RemoveButton.jsx'

// One treasure row. Before an item is chosen, the library ItemSearch picks it by
// name (no more typing raw game_ids). Once chosen: the ItemCard preview (masked-
// aware) plus qty, a mask (label players see + identify DC), sale class, and
// post-encounter state.
// creatures (77l2): the encounter's individual creatures; a gear line names the
// one carrying it (from_creature), so it moves only if that creature is killed.
// play=false (a module: authored content only) hides the post-encounter state, which
// is a run's play state and a module would drop.
// zvo4: what the sale class means at sale, in plain words.
const SALE_LABEL = { normal: 'half (item)', pure_treasure: 'full value (gem, art, coin)' }

// releasedNote (w0hv): on a released encounter, how much of the line stayed behind and why.
export default function TreasureLine({ treasure, creatures, play = true, disabled, releasedNote, onChange, onRemove }) {
  // On a phone the picker's level, category and trait filters fold behind
  // "Filters (n)", as on the display site (fm8k); desktop CSS hides the toggle.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filterCount, setFilterCount] = useState(0)
  if (disabled) return <TreasureText treasure={treasure} creatures={creatures} play={play} releasedNote={releasedNote} />
  const set = (fields) => onChange({ ...treasure, ...fields })
  const gameId = gameIdOf(treasure)
  const custom = isCustomTreasure(treasure) // freeform item (name + gp), not in the catalog
  const setCustom = (fields) => set({ ref: { json: { ...treasure.ref.json, ...fields } } })
  const dangling = Boolean(treasure.from_creature) && !(creatures || []).some((c) => c.key === treasure.from_creature)

  // The result picked at close-out (5nf0); a released encounter keeps showing it.
  const picked = DEGREES.find(([k]) => k === treasure.value_degree && typeof treasure.value_tiers?.[k] === 'number')

  const controls = (
    <div className="line treasure-controls">
      <label className="check">
        Qty
        <input type="number" min="1" value={treasure.qty} onChange={(e) => set({ qty: Number(e.target.value), _packQty: undefined })} />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={treasure.masked}
          onChange={(e) => set({ masked: e.target.checked })}
        />
        masked
      </label>
      {treasure.masked && (
        <>
          <input
            placeholder="mask label (what players see)"
            value={treasure.mask_label || ''}
            onChange={(e) => set({ mask_label: e.target.value })}
          />
          <input
            type="number"
            min="0"
            aria-label="identify DC"
            placeholder="DC"
            value={treasure.identify_dc || 0}
            onChange={(e) => set({ identify_dc: Number(e.target.value) })}
          />
        </>
      )}
      <label className="check">
        Sells at
        <select value={treasure.sale_class} onChange={(e) => set({ sale_class: e.target.value })}>
          {SALE_CLASSES.map((s) => (
            <option key={s} value={s}>{SALE_LABEL[s] || s}</option>
          ))}
        </select>
      </label>
      {play && (
        <select
          aria-label="state"
          value={treasure.state}
          onChange={(e) => set({ state: e.target.value })}
        >
          {TREASURE_STATES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={Boolean(treasure.value_tiers)}
          onChange={(e) => set({ value_tiers: e.target.checked ? {} : undefined })}
        />
        variable value
      </label>
      {treasure.value_tiers && (
        <span className="value-tiers" data-testid="value-tiers" title="gp by degree of success — the budget counts Success until a check result is picked at close-out">
          {[
            ['success', 'success'],
            ['failure', 'failure'],
            ['crit_failure', 'crit fail'],
            ['crit_success', 'crit success'],
          ].map(([k, label]) => (
            <label key={k} className="tier">
              {label}
              <input
                type="number"
                min="0"
                step="0.1"
                aria-label={`${label} (gp)`}
                value={cpToGp(treasure.value_tiers[k])}
                onChange={(e) => set({ value_tiers: { ...treasure.value_tiers, [k]: gpToCp(e.target.value) } })}
              />
            </label>
          ))}
        </span>
      )}
      {picked && (
        <span className="muted" data-testid="picked-result">
          Check result: {picked[1]}, {formatGp(treasure.value_tiers[picked[0]])}{treasure.qty > 1 && ' each'}
        </span>
      )}
      {releasedNote && <span className="muted" data-testid="released-note">{releasedNote}</span>}
      {creatures && (creatures.length > 0 || treasure.from_creature) && (
        <select
          aria-label="from"
          value={treasure.from_creature || ''}
          onChange={(e) => set({ from_creature: e.target.value || undefined })}
        >
          <option value="">from: —</option>
          {creatures.map((c) => (
            <option key={c.key} value={c.key}>from: {c.label}</option>
          ))}
          {dangling && <option value={treasure.from_creature}>from: (removed creature)</option>}
        </select>
      )}
      {dangling && (
        <span className="error" data-testid="from-dangling">source creature removed: moves as ordinary treasure</span>
      )}
      <RemoveButton label="treasure" onRemove={onRemove} />
    </div>
  )

  // Freeform/custom item: a name + gp value for loot not in the pfsrd2 catalog
  // (gems, art, trophies, quest items). Renders inline (no ItemCard) over the shared
  // controls, and its value counts toward the treasure total via budget.js.
  if (custom) {
    return (
      <div className="treasure-line-wrap">
        <div className="line custom-treasure" data-testid="custom-treasure">
          <input
            className="grow"
            aria-label="custom item name"
            placeholder="custom item name (e.g. peridot bead)"
            value={treasure.ref.json.name || ''}
            onChange={(e) => setCustom({ name: e.target.value })}
          />
          <label className="custom-value">
            <input
              type="number"
              min="0"
              step="0.1"
              aria-label="value (gp)"
              placeholder="gp"
              value={cpToGp(treasure.ref.json.value_cp)}
              onChange={(e) => setCustom({ value_cp: gpToCp(e.target.value) })}
            />{' '}
            gp
          </label>
          <button type="button" className="link" onClick={() => set({ ref: { game_id: '' }, variant: '' })}>
            choose a catalog item instead
          </button>
        </div>
        {treasure.masked && (
          <p className="muted mask-note">Players see: {treasure.mask_label || 'Unidentified Item'}</p>
        )}
        {controls}
      </div>
    )
  }

  if (!gameId) {
    return (
      <div className="line treasure-line">
        <div className={`item-search grow${filtersOpen ? ' filters-open' : ''}`}>
          <button
            type="button"
            className={`filters-toggle${filterCount ? ' is-set' : ''}`}
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((o) => !o)}
          >
            Filters{filterCount ? ` (${filterCount})` : ''} {filtersOpen ? '▴' : '▾'}
          </button>
          <BookItemSearch line={treasure} onPick={set} onFilterCount={setFilterCount} placeholder="search an item…" />
        </div>
        <button
          type="button"
          className="link add-custom-treasure"
          onClick={() => set({ ref: customTreasureRef(), variant: '' })}
        >
          + custom item
        </button>
        <RemoveButton label="treasure" onRemove={onRemove} />
      </div>
    )
  }

  return (
    <div className="treasure-line-wrap">
      <ItemComposeView treasure={treasure} onChange={onChange} />
      {treasure.masked && (
        <p className="muted mask-note">Players see: {treasure.mask_label || 'Unidentified Item'}</p>
      )}
      <button type="button" className="link" onClick={() => set(noItem(treasure))}>change item</button>
      {controls}
    </div>
  )
}

// fdh8c: the line for someone who can only read. play: a run's line also has the state it was left in.
function TreasureText({ treasure: t, creatures, play, releasedNote }) {
  const custom = isCustomTreasure(t)
  if (!custom && !gameIdOf(t)) return <p className="muted">— no item</p>
  const many = Number(t.qty ?? 1) !== 1 // 0 is said too
  const from = t.from_creature && (creatures?.find((c) => c.key === t.from_creature)?.label || 'a creature that was removed')
  const tiers = DEGREES.filter(([k]) => typeof t.value_tiers?.[k] === 'number')
  const picked = tiers.find(([k]) => k === t.value_degree)
  return (
    <div className="treasure-line-wrap read-treasure">
      {custom ? (
        <h3 className="read-head">
          {many && `${t.qty} × `}{t.ref.json.name || 'Custom item'}
          {t.ref.json.value_cp != null && <span className="read-kind"> — {formatGp(t.ref.json.value_cp)}{many && ' each'}</span>}
        </h3>
      ) : (
        <>
          <ItemComposeView treasure={t} disabled />
          {many && <p>Quantity: {t.qty}</p>}
        </>
      )}
      {t.masked && <p>Players see: {t.mask_label || 'Unidentified Item'}{Number(t.identify_dc) > 0 && ` (identify DC ${t.identify_dc})`}</p>}
      <p className="muted">{[SALE_LABEL[t.sale_class] && `Sells at ${SALE_LABEL[t.sale_class]}`, from && `from ${from}`, play && t.state && t.state !== 'intact' && t.state.replace('_', ' ')].filter(Boolean).join(' · ')}</p>
      {tiers.length > 0 && <p className="muted" data-testid="value-tiers">Worth by result: {tiers.map(([k, name]) => `${name} ${formatGp(t.value_tiers[k])}`).join(', ')}</p>}
      {picked && <p data-testid="picked-result">Check result: {picked[1]}, {formatGp(t.value_tiers[picked[0]])}{many && ' each'}</p>}
      {releasedNote && <p data-testid="released-note">{releasedNote}</p>}
    </div>
  )
}
