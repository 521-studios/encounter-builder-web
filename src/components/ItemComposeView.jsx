import { useEffect, useRef, useState } from 'react'
import {
  ItemCard,
  ItemSlotPicker,
  fetchEligible,
  applyItemEffect,
  mergeItemPatches,
  customizedItem,
  entryKey,
  itemPriceCp,
} from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import { baseIds, idsOf, refGameId } from '../ids.js'
import { buildItemRef, materialPriceCp } from '../itemRef.js'
import { applyAtRank, applyNamed, rankPriceCp, rankVariant } from '../itemQuery.js'
import { variantIndex } from '../variants.js'

// The spell rank of a scroll's or wand's version; undefined for any other item, or none chosen.
const versionRank = (item, variantName) =>
  variantName ? item?.stat_block?.variants?.find((v) => v.name === variantName)?.spell_rank : undefined

// Injectable dependencies — the async client/library calls and the two library
// components this view drives. Production uses these real ones; a test injects fakes
// (Node 24 has no unflagged test:mock.module, so this DI bag is the seam). The pure
// transforms customizedItem/mergeItemPatches stay imported directly — they're tolerant
// of a minimal item, so nothing to fake. (j54u)
const defaultDeps = {
  api: pfsrd2, // entryFull / applyItemPost / templatesGet / suggestSpells
  applyItemEffect,
  fetchEligible,
  SlotPicker: ItemSlotPicker,
  Card: ItemCard,
}

const applyMessage = (e) => (e.status === 409 ? `Not allowed: ${e.body || 'ineligible'}` : errorMessage(e))

// A treasure item with rune/material/spell composition — the item analog of
// MonsterView. The library owns the machinery (eligible/apply + the ItemSlotPicker);
// this wires it to the web (signed POST) and persists the result as a derived
// ContentRef on the treasure line:
//   pristine  { entry_id, game_id }
//   derived   { base:{entry_id,game_id}, modifications:[{effect_entry_id,effect_game_id,effect_name,grade}], json:<resolved> }
//
// The applied-effect stack is reconstructed on mount by re-applying the stored
// modifications, so remove/clear, the custom name, and change-highlighting survive a
// reload. Composition is opt-in behind a "Customize" toggle (Devon's flow: select →
// Customize → panel); a plain catalog item just renders its card until then.
export default function ItemComposeView({ treasure, onChange, disabled, deps = defaultDeps }) {
  const { api, applyItemEffect, fetchEligible, SlotPicker, Card } = deps
  const ref = treasure.ref || {}
  const baseGameId = refGameId(ref)
  const ids = baseIds(ref)

  const [base, setBase] = useState(null)
  const [stack, setStack] = useState([]) // [{ effect:{entry_id,game_id,name}, grade, item, patches }]
  const [name, setName] = useState('')
  const [eligibility, setEligibility] = useState(null)
  const [customizing, setCustomizing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reranking, setReranking] = useState(false) // re-applying the spell for a newly chosen version
  const versionPick = useRef(0) // only the newest version pick's re-apply lands
  const [error, setError] = useState(null) // FATAL: the base item couldn't load — nothing to show
  const [applyError, setApplyError] = useState(null) // non-fatal: a customize/apply refusal, shown inline
  // The line as it is now, for writes that follow an await (a qty typed meanwhile stays).
  const latest = useRef({ treasure, onChange, name })
  useEffect(() => {
    latest.current = { treasure, onChange, name }
  })

  // Load the base item and rebuild the applied-effect stack from the ref by
  // re-applying each stored modification (mirrors MonsterView). Deriving fresh gives
  // current change-highlighting and lets the GM keep stacking.
  useEffect(() => {
    let alive = true
    setBase(null)
    setStack([])
    setName('')
    setCustomizing(false)
    setEligibility(null)
    setError(null)
    setApplyError(null)
    setBusy(false)
    setReranking(false)
    ;(async () => {
      try {
        const b = await api.entryFull(baseGameId)
        if (!alive) return
        setBase(b)
        const stored = (ref.modifications || []).map((m) => {
          const effect = idsOf(m, { from: 'effect_' })
          return {
            effect: { ...effect, name: m.effect_name || entryKey(effect) },
            grade: m.grade ?? null,
            form: m.form ?? null,
            price_cp: typeof m.price_cp === 'number' ? m.price_cp : null, // persisted component price (4den)
            price_mode: m.price_mode || 'add', // how it combines into the total (qeai); eligibility isn't loaded on rebuild
          }
        })
        const rebuilt = await reapply(b, stored, treasure.variant)
        if (!alive) return
        setStack(rebuilt)
        // A stored custom name (in ref.json) that differs from the base seeds the field.
        const storedName = ref.json?.name
        if (storedName && storedName !== b.name) setName(storedName)
        // A composed line renders collapsed on load — the resolved card (name +
        // highlighted changes, from the rebuilt stack) plus a Customize button to
        // re-open the panel. Auto-expanding every treasure line's rune browser (and
        // eagerly fetching eligibility for each) would be cluttered and slow.
        if (treasure._compose && !disabled) await composeNamed(b, treasure._compose, () => alive)
      } catch (e) {
        if (!alive) return
        setError(`${treasure._compose ? `${treasure._compose.name}: ` : ''}${errorMessage(e)}`)
        // Still a picked item: stop waiting to compose, so the line saves.
        if (treasure._compose) latest.current.onChange({ ...latest.current.treasure, _compose: undefined })
      }
    })()
    return () => {
      alive = false
      versionPick.current++
    }
    // Rebuild only when the BASE item changes, not on our own ref writes.
  }, [baseGameId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Puts the stack's effects on the base item again, in order. A scroll's or wand's spell
  // ('set') goes on at the rank of the version named (rfvm).
  async function reapply(b, entries, variantName) {
    const done = []
    for (const x of entries) {
      const res = await applyAtRank(
        applyItemEffect,
        {
          post: api.applyItemPost,
          itemGameId: baseGameId,
          item: done.length ? done[done.length - 1].item : b,
          effectGameId: entryKey(x.effect),
          grade: x.grade ?? undefined,
          // A material re-applies with its shield form and price mode, so the API
          // re-prices the card as it was composed (7r9w).
          form: x.form ?? undefined,
          price: x.price_mode === 'replace-base' ? 'replace' : undefined,
        },
        x.price_mode === 'set' ? versionRank(b, variantName) : undefined,
      )
      // `applied` labels the picker tag and the patches.
      done.push({ ...x, applied: res.applied || x.effect.name, item: res.item, patches: res.patches })
    }
    return done
  }

  const current = customizedItem(base, stack, name)
  const variants = (current?.stat_block && current.stat_block.variants) || []
  const vIndex = variantIndex(variants, treasure.variant)

  // The copper price of an applied rune at a chosen grade, from the loaded eligibility
  // (grades now carry price_cp). The picker passes grade = the grade's LEVEL; a
  // single-grade rune may apply with no level, so fall back to its only grade. null when
  // the rune/grade or its price can't be resolved, which leaves the whole line unpriced
  // rather than undercounting. (4den)
  function gradePriceCp(effect, gradeLevel) {
    const runes = eligibility?.runes
    if (!runes) return null
    const rune = [...(runes.fundamental || []), ...(runes.property || [])].find((r) => entryKey(r) === entryKey(effect))
    const grades = rune?.grades || []
    const g = (gradeLevel != null && grades.find((x) => x.level === gradeLevel)) || (grades.length === 1 ? grades[0] : null)
    return g && typeof g.price_cp === 'number' ? g.price_cp : null
  }

  // How an applied component prices into the treasure total ({price_cp, price_mode}):
  // a graded precious material (materialPriceCp) adds to the base price, or replaces
  // it when the GM ticks the picker's replace box (`price: 'replace'`; Devon, 7r9w); a rune adds
  // its grade price to the base; a scroll/wand spell sets the whole price to the
  // holder's rank variant; a staff is tier-priced by its base variant
  // (Greater/Major/True), so its spells add nothing (76bn).
  function componentPricing(effect, grade, spellRank, gradePrice, price) {
    if (gradePrice) {
      return { price_cp: materialPriceCp(gradePrice, base), price_mode: price === 'replace' ? 'replace-base' : 'add' }
    }
    if (spellRank == null) return { price_cp: gradePriceCp(effect, grade), price_mode: 'add' }
    if (eligibility?.spells?.holder === 'staff') return { price_cp: 0, price_mode: 'add' }
    return { price_cp: rankPriceCp(base, spellRank), price_mode: 'set' }
  }

  // The base item's price in copper, summed with the applied runes' prices to give the
  // composed total that buildItemRef stores for the treasure budget. Honors the selected
  // variant like the non-derived budget path (budget.js itemPriceCp(entry, line.variant)).
  function persist(nextStack, nextName) {
    const { treasure: line, onChange: change } = latest.current
    const basePriceCp = base ? itemPriceCp(base, line.variant || undefined) : null
    change({ ...line, ref: buildItemRef(ids, nextStack, nextName, basePriceCp) })
  }

  // n5qd: a line picked by its book name ("+1 striking pick", "scroll of mending") gets
  // its runes or spell on the base item just loaded (b), then is saved once.
  async function composeNamed(b, want, isAlive) {
    setBusy(true)
    const { stack: next, error: failure } = await applyNamed(b, want, {
      eligible: () => fetchEligible({ get: api.templatesGet, itemGameId: baseGameId }),
      apply: (item, e) =>
        applyItemEffect({ post: api.applyItemPost, itemGameId: baseGameId, item, effectGameId: entryKey(e), grade: e.grade }),
      isAlive,
    })
    if (!isAlive()) return
    const { treasure: line, onChange: change } = latest.current
    const nextName = failure ? '' : want.name // a part-made item keeps its own name
    const variant = (want.spell && rankVariant(b, want.spell.rank)?.name) || line.variant
    setStack(next)
    setName(nextName)
    setApplyError(failure && `Couldn't make ${want.name}. ${applyMessage(failure)}`)
    setBusy(false)
    change({
      ...line,
      variant,
      _compose: undefined,
      ref: buildItemRef(ids, next, nextName, itemPriceCp(b, variant || undefined)),
    })
  }

  async function startCustomize() {
    setCustomizing(true)
    setApplyError(null)
    try {
      const elig = await fetchEligible({ get: api.templatesGet, itemGameId: baseGameId })
      if (!elig) throw new Error('Could not load what can be applied to this item.')
      setEligibility(elig)
    } catch (e) {
      // Non-fatal: the base item still renders. Drop back out of customize mode so the
      // Customize button reappears (the picker never opened — eligibility is null), giving
      // the GM a retry affordance alongside the inline error.
      setCustomizing(false)
      setApplyError(errorMessage(e))
    }
  }

  // spellRank is set only when applying a spell to a holder (scroll/wand/staff); it
  // switches pricing from additive rune grades to the holder's per-rank variant price.
  // gradePrice is the chosen /eligible grade_prices row for a graded material (76bn);
  // price is the picker's 'add' | 'replace' for it (7r9w).
  async function applyEffect(effect, grade, spellRank = null, gradePrice = null, price = undefined) {
    const form = gradePrice?.form || undefined
    const currentItem = stack.length ? stack[stack.length - 1].item : base
    // A version already chosen above the spell's own rank holds the spell at that rank (rfvm).
    const chosenRank = spellRank == null ? undefined : versionRank(base, latest.current.treasure.variant)
    const heldRank = chosenRank > spellRank ? chosenRank : spellRank
    setBusy(true)
    setApplyError(null)
    try {
      const res = await applyAtRank(
        applyItemEffect,
        {
          post: api.applyItemPost,
          itemGameId: baseGameId,
          item: currentItem,
          effectGameId: entryKey(effect),
          grade,
          form,
          price,
        },
        chosenRank > spellRank ? chosenRank : undefined,
      )
      const next = [
        ...stack,
        {
          effect: { ...idsOf(effect), name: effect.name },
          applied: res.applied || effect.name, // the resolved label (e.g. "Weapon Potency (+1)")
          grade: grade ?? null,
          form: form ?? null,
          ...componentPricing(effect, grade, heldRank, gradePrice, price), // price_cp + price_mode (4den/qeai/76bn/7r9w)
          item: res.item,
          patches: res.patches,
        },
      ]
      setStack(next)
      persist(next, name)
    } catch (e) {
      // A boundary refusal (409) is a GM-facing "not allowed", not a crash — surface it
      // inline (the compose panel + item card stay put) rather than replacing the view.
      setApplyError(applyMessage(e))
    }
    setBusy(false)
  }

  // A composed line bakes its price into ref.price_cp, which the budget reads directly
  // (ignoring line.variant), so a new version re-derives it from that version's base price.
  // A pristine line is budgeted via line.variant, so its ref is untouched. (4den)
  // A scroll's or wand's spell costs what the chosen rank does ('set') and is held at that
  // rank, so it is applied again (rfvm). The version and price save at once, without
  // waiting for that; if it fails, they stay and the error shows.
  async function onVersion(i) {
    const variant = variants[i] ? variants[i].name : ''
    const versionCp = base ? itemPriceCp(base, variant || undefined) : null
    const repriced = stack.map((x) => (x.price_mode === 'set' ? { ...x, price_cp: versionCp } : x))
    setStack(repriced)
    onChange({ ...treasure, variant, ref: stack.length ? buildItemRef(ids, repriced, name, versionCp) : treasure.ref })
    if (!repriced.some((x) => x.price_mode === 'set')) return
    const pick = ++versionPick.current
    setReranking(true)
    setApplyError(null)
    try {
      const next = await reapply(base, repriced, variant)
      if (pick !== versionPick.current) return
      setStack(next)
      const { treasure: line, onChange: change, name: latestName } = latest.current
      change({ ...line, ref: buildItemRef(ids, next, latestName, versionCp) })
    } catch (e) {
      if (pick !== versionPick.current) return
      setApplyError(`Couldn't change the spell's rank. ${applyMessage(e)}`)
    }
    setReranking(false)
  }

  // Removing an effect while its re-apply is on the way must not bring it back.
  function cancelRerank() {
    versionPick.current++
    setReranking(false)
  }

  // The custom name belongs to the COMPOSED item (buildItemRef only persists it with
  // a modification). So when the composition empties, clear the name too — otherwise
  // the field would show a name that silently won't survive reload.
  function onRemoveLast() {
    cancelRerank()
    const next = stack.slice(0, -1)
    const nextName = next.length ? name : ''
    setStack(next)
    if (!next.length) setName('')
    persist(next, nextName)
  }
  function onClearAll() {
    cancelRerank()
    setStack([])
    setName('')
    persist([], '')
  }
  function onNameChange(v) {
    setName(v)
    persist(stack, v)
  }

  if (error) return <p className="error">Could not load item: {error}</p>
  if (!current) return <p className="muted">Loading item…</p>

  const needsPick = variants.length > 1 && vIndex < 0 && !disabled && !customizing && !busy
  return (
    <div className="itemcard">
      {busy && !customizing && <p className="muted" role="status">Adding {treasure._compose?.name || 'runes'}…</p>}
      {!disabled && !customizing && !busy && (
        <button type="button" className="link" data-testid="customize-item" onClick={startCustomize}>
          Customize
        </button>
      )}
      {applyError && (
        <p className="error" data-testid="apply-error">
          {applyError}
        </p>
      )}
      {customizing && eligibility && !disabled && (
        <SlotPicker
          eligibility={eligibility}
          name={name}
          onNameChange={onNameChange}
          stack={stack}
          loading={busy || reranking}
          onApply={(candidate, { grade, gradePrice, price }) => applyEffect(candidate, grade, null, gradePrice, price)}
          // The spell search row carries `level` = the spell's rank, which prices the
          // scroll/wand by its matching rank variant (qeai).
          onApplySpell={(spell) => applyEffect(spell, undefined, spell.level ?? null)}
          onRemoveLast={onRemoveLast}
          onClearAll={onClearAll}
          searchSpells={api.suggestSpells}
        />
      )}
      {needsPick ? <p className="variant-hint">Choose a version below to lock this item in.</p> : null}
      <Card
        data={current}
        heading={name.trim() || undefined}
        patches={mergeItemPatches(stack)}
        variant={vIndex}
        onVariantChange={disabled ? undefined : onVersion}
      />
    </div>
  )
}
