import { formatGp } from '@521studios/pfsrd2-display'
import {
  CURRENCIES,
  DEGREES,
  EXCLUSION_REASONS,
  EXCLUSION_REASON_LABELS,
  POOL_NOT_FOUND_NOTE,
  coinCp,
  creatureName,
  creatures as listCreatures,
  gearLeftBehind,
  hasTreasureContent,
  treasureMoving,
} from '../model.js'
import { unitPriceCp } from '../budget.js'
import { treasureName } from './EncounterPrintSheet.jsx'

// Is an item/coin exclusion missing its reason or note? Release waits on these.
function missingWhy(state, note) {
  return !state || state === 'intact' || !(note || '').trim()
}

// The close-out treasure package (we5k.2.5): every pool's loot and coin in
// content order, with what moves to the party. The GM sets how many of each line
// move (any shortfall needs a reason + note), excludes coin drops the same way,
// and marks a gated pool not found (its loot + coin stay behind). Release lives
// here — it's the last step of close-out.
// A line worth different amounts by degree of success (5nf0) takes the degree the
// party rolled; no pick releases it at its normal price and never blocks release.
// Gear from a creature that wasn't killed (77l2) stays behind by default and needs
// no note; the GM can still type a different moving qty, which then needs one.
export default function TreasurePackage({ content, entryOf, kills, onChange, onRelease, releasing, saving, pending = [] }) {
  const creatureLabel = Object.fromEntries(listCreatures(content, (c) => creatureName(c, entryOf)).map((c) => [c.key, c.label]))
  const setItem = (id, fields) =>
    onChange(content.map((c) => (c.id === id ? { ...c, ...fields } : c)))

  let unfound = false
  let movingCp = 0
  let excludedCp = 0
  let todo = 0
  const rows = []
  for (const c of content) {
    if (c.type === 'pool') {
      const p = c.pool || {}
      const check = Boolean(p.gate && (p.gate.skill || p.gate.dc))
      // Not found keeps the loot back even once the module drops the check, as in the API.
      unfound = Boolean(p.not_found)
      const gated = check || unfound
      if (!p.name && !gated) continue
      rows.push(
        <li key={c.id} className="package-pool" data-testid="package-pool">
          <strong>{p.name || 'Treasure'}</strong>
          {gated && (
            <label className="check">
              <input
                type="checkbox"
                aria-label={`${p.name || 'pool'} found`}
                checked={!p.not_found}
                onChange={(e) => setItem(c.id, { pool: { ...p, not_found: !e.target.checked } })}
              />
              found{check && ` (${p.gate.skill || 'Skill'}${p.gate.dc ? ` DC ${p.gate.dc}` : ''})`}
            </label>
          )}
        </li>,
      )
    } else if (c.type === 'treasure') {
      const t = c.treasure || {}
      if (!hasTreasureContent(t)) continue
      const qty = Number(t.qty) || 0
      const behind = !unfound && gearLeftBehind(t, content, kills)
      const moving = unfound || behind ? 0 : treasureMoving(t)
      const short = !unfound && !behind && moving < qty
      if (short && missingWhy(t.state, t.state_note)) todo++
      const set = (fields) => setItem(c.id, { treasure: { ...t, ...fields } })
      // The live default: 0 for gear of a creature not killed, else the whole line.
      const byDefault = gearLeftBehind({ ...t, qty_moving: undefined }, content, kills) ? 0 : qty
      const setMoving = (n) => {
        n = Math.max(0, Math.min(Math.round(Number(n) || 0), qty))
        if (n === byDefault && n >= qty) set({ qty_moving: undefined, state: 'intact', state_note: '' })
        else if (n === byDefault) set({ qty_moving: undefined })
        else if (n >= qty) set({ qty_moving: qty, state: 'intact', state_note: '' })
        else set({ qty_moving: n, state: t.state && t.state !== 'intact' ? t.state : '' })
      }
      const from = creatureLabel[t.from_creature] // gear: whose it is
      const name = treasureName(t, entryOf)
      const label = from ? `${name}, from ${from}` : name
      const tiers = DEGREES.filter(([k]) => typeof t.value_tiers?.[k] === 'number')
      const each = qty > 1 ? ' each' : ''
      const normal = tiers.length ? unitPriceCp(t, entryOf) : null
      rows.push(
        <li key={c.id} className="package-item" data-testid="package-item">
          <label>
            <input
              type="number"
              min={0}
              max={qty}
              aria-label={`${label} moving`}
              value={moving}
              disabled={unfound}
              onChange={(e) => e.target.value !== '' && setMoving(e.target.value)} // a cleared box isn't 0
            />
            {' '}of {qty} × {name}
            {from && <span className="muted" data-testid={behind ? 'package-not-killed' : undefined}>, from {from}{behind && `, not killed: ${EXCLUSION_REASON_LABELS.left_behind}`}</span>}
          </label>
          {unfound && <span className="muted"> — {EXCLUSION_REASON_LABELS.left_behind}: {POOL_NOT_FOUND_NOTE}</span>}
          {moving > 0 && tiers.length > 0 && (
            <select
              aria-label={`${label} check result`}
              value={tiers.some(([k]) => k === t.value_degree) ? t.value_degree : ''}
              onChange={(e) => set({ value_degree: e.target.value || undefined })}
            >
              <option value="">no check result: {normal != null ? `${formatGp(normal)}${each}` : 'normal price'}</option>
              {tiers.map(([k, label]) => (
                <option key={k} value={k}>{label}: {formatGp(t.value_tiers[k])}{each}</option>
              ))}
            </select>
          )}
          {short && <Why value={t} label={label} onChange={set} />}
        </li>,
      )
    } else if (c.type === 'coin') {
      const coin = c.coin || {}
      const cp = coinCp(coin)
      if (!cp) continue
      const excluded = unfound || Boolean(coin.state && coin.state !== 'intact')
      if (excluded) excludedCp += cp
      else movingCp += cp
      const label = CURRENCIES.filter((k) => coin[k] > 0).map((k) => `${coin[k]} ${k}`).join(' · ')
      const set = (fields) => setItem(c.id, { coin: { ...coin, ...fields } })
      if (!unfound && excluded && !(coin.state_note || '').trim()) todo++
      rows.push(
        <li key={c.id} className="package-item" data-testid="package-coin">
          <label className="check">
            <input
              type="checkbox"
              aria-label={`${label} moving`}
              checked={!excluded}
              disabled={unfound}
              onChange={(e) => set(e.target.checked ? { state: undefined, state_note: undefined } : { state: 'consumed', state_note: '' })}
            />
            Coin: {label}
          </label>
          {unfound && <span className="muted"> — {EXCLUSION_REASON_LABELS.left_behind}: {POOL_NOT_FOUND_NOTE}</span>}
          {!unfound && excluded && <Why value={coin} label={label} onChange={set} />}
        </li>,
      )
    }
  }

  return (
    <section className="treasure-package" aria-label="Treasure package" data-testid="treasure-package">
      <h3>Treasure package</h3>
      {rows.length ? <ul className="package-list">{rows}</ul> : <p className="muted">No treasure in this encounter.</p>}
      {pending.length > 0 && (
        <p className="muted" data-testid="package-pending">
          Pending, not released until its outcome is ticked:{' '}
          {pending.map((c) => (c.type === 'coin' ? `${formatGp(coinCp(c.coin))} coin` : treasureName(c.treasure, entryOf))).join(', ')}
        </p>
      )}
      <p className="muted" data-testid="package-coins">
        Coins: {formatGp(movingCp)} moving{excludedCp > 0 && ` · ${formatGp(excludedCp)} excluded`}
      </p>
      {todo > 0 && (
        <p className="error" data-testid="package-todo">
          {todo} {todo === 1 ? 'exclusion needs' : 'exclusions need'} a reason and a note before release.
        </p>
      )}
      <button onClick={onRelease} disabled={releasing || saving || todo > 0}>
        {releasing ? 'Releasing…' : 'Release to party'}
      </button>
    </section>
  )
}

// Reason + note for whatever part of a line/coin drop doesn't move.
function Why({ value, label, onChange }) {
  return (
    <span className="package-why">
      <select
        aria-label={`${label} reason`}
        value={value.state && value.state !== 'intact' ? value.state : ''}
        onChange={(e) => onChange({ state: e.target.value })}
      >
        <option value="" disabled>reason…</option>
        {EXCLUSION_REASONS.map((r) => (
          <option key={r} value={r}>{EXCLUSION_REASON_LABELS[r]}</option>
        ))}
      </select>
      <input
        aria-label={`${label} note`}
        placeholder="what happened"
        value={value.state_note || ''}
        onChange={(e) => onChange({ state_note: e.target.value })}
      />
    </span>
  )
}
