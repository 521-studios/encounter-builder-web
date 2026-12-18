import { VARIANT_KINDS, activeVariant, newVariant, removeVariant } from '../model.js'

// gql1.4: an encounter's printed scalings (PFS subtier, party size, condition).
// One content list; each row says which variants it plays in (none = all).

// VariantsEditor is the Config tab's list of variants plus the PFS bundle count.
export function VariantsEditor({ enc, disabled, patch }) {
  const variants = enc.variants || []
  const add = () => patch({ variants: [...variants, newVariant(variants)] })
  // Opt-in (Devon): nothing new shows until a GM adds a variant.
  if (!variants.length) {
    return disabled ? null : (
      <p className="variants-add">
        <button type="button" className="link" data-testid="add-variant" onClick={add}>
          + Variant (subtier, party size or condition)
        </button>
      </p>
    )
  }
  const set = (i, fields) => patch({ variants: variants.map((v, j) => (j === i ? { ...v, ...fields } : fields.default ? { ...v, default: false } : v)) })
  return (
    <fieldset className="variants" data-testid="variants">
      <legend>Variants</legend>
      <p className="muted">Subtiers, party sizes or conditions the book prints. Tag each row with the variants it appears in.</p>
      {variants.map((v, i) => (
        <div key={v.id} className="variant-row">
          <input aria-label={`variant ${i + 1} name`} placeholder="e.g. Subtier 3-4" value={v.name} disabled={disabled} onChange={(e) => set(i, { name: e.target.value })} />
          <select aria-label={`variant ${i + 1} kind`} value={v.kind} disabled={disabled} onChange={(e) => set(i, { kind: e.target.value })}>
            {Object.entries(VARIANT_KINDS).map(([k, label]) => (
              <option key={k} value={k}>{label}</option>
            ))}
          </select>
          <label>
            <input type="radio" name={`variant-default-${enc.id}`} checked={!!v.default} disabled={disabled} onChange={() => set(i, { default: true })} /> Default
          </label>
          {!disabled && (
            <button type="button" className="link danger" aria-label={`Remove variant ${v.name || i + 1}`} onClick={() => patch(removeVariant(enc, v.id))}>
              Remove
            </button>
          )}
        </div>
      ))}
      {!disabled && (
        <p className="variants-add">
          <button type="button" className="link" data-testid="add-variant" onClick={add}>
            + Variant
          </button>
        </p>
      )}
      {/* PFS-only, so only once a subtier exists. */}
      {variants.some((v) => v.kind === 'subtier') && (
        <label className="field variants-bundles">
          <span>Treasure bundles</span>
          <input type="number" min="0" aria-label="treasure bundles" value={enc.treasure_bundles || ''} disabled={disabled} onChange={(e) => patch({ treasure_bundles: e.target.value })} />
        </label>
      )}
    </fieldset>
  )
}

const label = (v) => v.name || 'Unnamed variant'

// VariantPicker chooses the variant being played: saved per run; in a module it
// previews (the budget follows it) and isn't saved.
export function VariantPicker({ enc, play, disabled, onPick }) {
  const variants = enc.variants || []
  if (!variants.length) return null
  return (
    <label className="field variant-picker">
      <span>{play ? 'Playing' : 'Preview as'}</span>
      <select aria-label="variant" value={activeVariant(enc)} disabled={disabled} onChange={(e) => onPick(e.target.value)}>
        {variants.map((v) => (
          <option key={v.id} value={v.id}>{label(v)}{v.default ? ' (default)' : ''}</option>
        ))}
      </select>
    </label>
  )
}

// gql1.4.1: a run sets every encounter to one variant by name (PFS picks a subtier
// once per table). Encounters with no variant of that name, and released ones, keep
// theirs. onSet(name) does the writes; the select only offers names some encounter has.
export function RunVariantAll({ encounters, onSet }) {
  const names = [...new Set(encounters.flatMap((e) => (e.variants || []).map(label)))]
  if (!names.length) return null
  // When every encounter with variants plays the same name, show it (Design, #215).
  const playing = [...new Set(encounters.filter((e) => e.variants?.length).map((e) => {
    const v = e.variants.find((x) => x.id === activeVariant(e))
    return v ? label(v) : '' // none picked and no default: nothing shared
  }))]
  const current = playing.length === 1 ? playing[0] : ''
  return (
    <label className="field variant-picker run-variant-all">
      <span>Play every encounter as</span>
      <select aria-label="variant for every encounter" value={current} onChange={(e) => e.target.value && onSet(e.target.value)}>
        <option value="">choose…</option>
        {names.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  )
}

// setAllVariants returns [encounter, variant id] for each unreleased encounter that
// has a variant named `name` and isn't already playing it.
export function setAllVariants(encounters, name) {
  return encounters.flatMap((e) => {
    const v = (e.variants || []).find((x) => label(x) === name)
    return v && e.status !== 'released' && activeVariant(e) !== v.id ? [[e, v.id]] : []
  })
}

// RowVariants tags one content row with the variants it plays in; none pressed =
// every variant. Authoring only: a run shows no tags. Gear follows its creature,
// so it shows none either.
export function RowVariants({ variants, onlyIn = [], disabled, onChange }) {
  return <TagChips label="appears in variants" prefix="In:" none="all" options={variants} selected={onlyIn} disabled={disabled} onChange={onChange} />
}

// TagChips is a row of toggle chips over options [{id, name}]; none pressed =
// `none` (variants: every variant; n4ol resolutions: always earned).
export function TagChips({ label: groupLabel, prefix, none, options, selected = [], disabled, onChange }) {
  if (!options?.length) return null
  const toggle = (id) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  return (
    <div className="row-variants" role="group" aria-label={groupLabel}>
      <span className="muted" aria-hidden="true">{prefix}</span>
      {!selected.length && <span className="muted">{none} ·</span>}
      {options.map((v) => (
        <button key={v.id} type="button" className="chip" aria-pressed={selected.includes(v.id)} disabled={disabled} onClick={() => toggle(v.id)}>
          {label(v)}
        </button>
      ))}
    </div>
  )
}
