import { noItem } from '../itemQuery.js'
import { gameIdOf, emptyLoadoutItem } from '../model.js'
import BookItemSearch from './BookItemSearch.jsx'
import ItemComposeView from './ItemComposeView.jsx'

// A creature's equipment loadout (0o77 phase 1): compose catalog / runed weapons +
// armor and send them into the encounter loot. A loadout item is the same
// { ref, qty, variant } shape as treasure, so it reuses ItemComposeView (the runed-
// item authoring) verbatim; "→ treasure" hands the item(s) up to the editor, which
// drops them into the default treasure pool where budget.js prices them.
export default function LoadoutView({ loadout, disabled, onChange, onSendToTreasure }) {
  const setItem = (i, item) => onChange(loadout.map((x, j) => (j === i ? item : x)))
  const removeItem = (i) => onChange(loadout.filter((_, j) => j !== i))
  const equipped = loadout.filter(gameIdOf)

  return (
    <div className="loadout" data-testid="loadout">
      {loadout.map((item, i) => (
        <div className="loadout-line" data-testid="loadout-line" key={item._key}>
          {gameIdOf(item) ? (
            <>
              <ItemComposeView treasure={item} onChange={(it) => setItem(i, it)} disabled={disabled} />
              <div className="loadout-controls">
                {disabled ? (item.qty ?? 1) !== 1 && <span>Quantity: {item.qty}</span> : (
                  <input
                    type="number"
                    min="1"
                    aria-label="loadout qty"
                    value={item.qty || 1}
                    onChange={(e) => setItem(i, { ...item, qty: Number(e.target.value), _packQty: undefined })}
                  />
                )}
                {!disabled && (
                  <>
                    {onSendToTreasure && <button type="button" className="link" onClick={() => onSendToTreasure([item])}>→ treasure</button>}
                    <button type="button" className="link" onClick={() => setItem(i, { ...item, ...noItem(item) })}>change item</button>
                    <button type="button" className="link danger" onClick={() => removeItem(i)}>remove</button>
                  </>
                )}
              </div>
            </>
          ) : (
            !disabled && (
              <div className="loadout-search">
                <div className="item-search grow">
                  <BookItemSearch line={item} onPick={(fields) => setItem(i, { ...item, ...fields })} placeholder="search a weapon / armor…" />
                </div>
                <button type="button" className="link danger" onClick={() => removeItem(i)}>remove</button>
              </div>
            )
          )}
        </div>
      ))}
      {!disabled && (
        <div className="loadout-actions">
          <button type="button" className="link add-loadout" onClick={() => onChange([...loadout, emptyLoadoutItem()])}>+ equipment</button>
          {onSendToTreasure && equipped.length > 0 && (
            <button type="button" className="link" onClick={() => onSendToTreasure(equipped)}>send all to treasure</button>
          )}
        </div>
      )}
    </div>
  )
}
