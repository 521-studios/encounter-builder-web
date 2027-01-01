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
import { idProblem } from '../entryIds.js'
import { errorMessage } from '../api/errors.js'
import { baseIds, idsOf, refGameId } from '../ids.js'
import { buildItemRef, materialPriceCp } from '../itemRef.js'
import { applyAtRank, applyNamed, heldSpellRank, rankPriceCp, rankVariant, reapplyStack, versionRank } from '../itemQuery.js'
import { variantIndex } from '../variants.js'
import { useOutsideChanges } from '../useOutsideChanges.js'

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

// The library's apply error carries the body as text: {"error":"ineligible: <reason>"}.
function refusalReason(e) {
  let reason = e.body
  try {
    reason = JSON.parse(e.body).error
  } catch {
    // not JSON: shown as it is
  }
  return (reason || 'ineligible').replace(/^ineligible: /, '')
}
const applyMessage = (e) => (e.status === 409 ? `Not allowed: ${refusalReason(e)}` : errorMessage(e))

// A scroll's or wand's spell costs what the chosen version does.
const priceSpells = (stack, versionCp) => stack.map((x) => (x.price_mode === 'set' ? { ...x, price_cp: versionCp } : x))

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
  const [stack, setStack] = useState([]) // [{ effect:{entry_id,game_id,name}, grade, item, patches, version }]
  const [name, setName] = useState('')
  const [eligibility, setEligibility] = useState(null)
  const [customizing, setCustomizing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reranking, setReranking] = useState(false) // re-applying the spell for a newly chosen version
  const [error, setError] = useState(null) // FATAL: the base item couldn't load — nothing to show
  const [applyError, setApplyError] = useState(null) // non-fatal: a customize/apply refusal, shown inline
  const [loadFailed, setLoadFailed] = useState(false) // Customize couldn't get its options
  const [refused, setRefused] = useState([]) // [{ name, reason }] of saved effects this item can't take (wmaa): the line stays as saved until the GM removes them (pqny4)
  // The line as it is now, for writes that follow an await (a qty typed meanwhile stays).
  const latest = useRef()
  latest.current = { treasure, onChange, name, baseGameId }
  const panel = useRef(null) // holds the focus while Customize's options load, as the button pressed is gone

  const { changes, latest: latestChanges, own } = useOutsideChanges(treasure.ref)
  const ownRef = (...args) => own(buildItemRef(...args))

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
    setLoadFailed(false)
    setRefused([])
    setBusy(false)
    ;(async () => {
      try {
        const b = await api.entryFull(baseGameId)
        if (!alive) return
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
        const refusals = []
        const rebuilt = await reapplyStack(b, stored, treasure.variant, applyOne, (x, e) => refusals.push({ name: x.effect.name, reason: refusalReason(e) }))
        if (!alive) return
        // Shown only now: a change made before the effects are back on would save the item without them.
        setBase(b)
        setRefused(refusals)
        setStack(rebuilt)
        // A stored custom name (in ref.json) that differs from the base seeds the field.
        const storedName = ref.json?.name
        const customName = storedName && storedName !== b.name ? storedName : ''
        if (customName) setName(customName)
        // A spell saved at another rank than its version's (before rfvm, or when a re-apply
        // failed) is saved again: Party Treasure and print read ref.json as it is.
        const savedRank = heldSpellRank(ref.json)
        const rank = heldSpellRank(rebuilt[rebuilt.length - 1]?.item)
        if (!disabled && !refusals.length && savedRank != null && rank != null && savedRank !== rank) {
          const { treasure: line, onChange: change } = latest.current
          const versionCp = itemPriceCp(b, line.variant || undefined)
          const priced = priceSpells(rebuilt, versionCp)
          setStack(priced)
          change({ ...line, ref: ownRef(ids, priced, customName, versionCp) })
        }
        // A composed line renders collapsed on load — the resolved card (name +
        // highlighted changes, from the rebuilt stack) plus a Customize button to
        // re-open the panel. Auto-expanding every treasure line's rune browser (and
        // eagerly fetching eligibility for each) would be cluttered and slow.
        if (treasure._compose && !disabled) await composeNamed(b, treasure._compose, () => alive)
      } catch (e) {
        if (!alive) return
        setError((e?.status === 409 && idProblem(baseGameId)?.item) || `Could not load item: ${treasure._compose ? `${treasure._compose.name}: ` : ''}${errorMessage(e)}`)
        // Still a picked item: stop waiting to compose, so the line saves.
        if (treasure._compose) latest.current.onChange({ ...latest.current.treasure, _compose: undefined })
      }
    })()
    return () => {
      alive = false
    }
    // Rebuild only when the BASE item changes or the item was changed from outside, not on our own ref writes.
  }, [baseGameId, changes]) // eslint-disable-line react-hooks/exhaustive-deps

  const applyOne = (args) => applyItemEffect({ post: api.applyItemPost, itemGameId: baseGameId, ...args })

  // Hold a scroll's or wand's spell at the chosen version's rank (rfvm): a spell applied for
  // another version than the line has now goes on again, however that came about (a version
  // picked, also while the item loaded or the spell was being added). A newer pick or an
  // effect removed meanwhile cancels it.
  const version = treasure.variant || ''
  const outdated = Boolean(base) && !disabled && !busy && !refused.length && stack.some((x) => x.price_mode === 'set' && x.version !== version)
  useEffect(() => {
    if (!outdated) return undefined
    let alive = true
    setReranking(true)
    setApplyError(null)
    const versionCp = itemPriceCp(base, version || undefined)
    const priced = priceSpells(stack, versionCp)
    reapplyStack(base, priced, version, applyOne)
      .then((next) => {
        if (!alive) return
        setStack(next)
        const { treasure: line, onChange: change, name: latestName } = latest.current
        change({ ...line, ref: ownRef(ids, next, latestName, versionCp) })
      })
      .catch((e) => alive && setApplyError(`Couldn't change the spell's rank. ${applyMessage(e)}`))
      .finally(() => alive && setReranking(false))
    return () => {
      alive = false
      setReranking(false)
    }
  }, [outdated, version, stack, base]) // eslint-disable-line react-hooks/exhaustive-deps

  const kept = refused.length > 0 // shown as it was saved; print and release read that copy too
  const current = (kept && ref.json) || customizedItem(base, stack, name)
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
  // holder's rank variant.
  function componentPricing(effect, grade, spellRank, gradePrice, price) {
    if (gradePrice) {
      return { price_cp: materialPriceCp(gradePrice, base), price_mode: price === 'replace' ? 'replace-base' : 'add' }
    }
    if (spellRank == null) return { price_cp: gradePriceCp(effect, grade), price_mode: 'add' }
    return { price_cp: rankPriceCp(base, spellRank), price_mode: 'set' }
  }

  // The base item's price in copper, summed with the applied runes' prices to give the
  // composed total that buildItemRef stores for the treasure budget. Honors the selected
  // variant like the non-derived budget path (budget.js itemPriceCp(entry, line.variant)).
  function persist(nextStack, nextName) {
    setRefused([])
    const { treasure: line, onChange: change } = latest.current
    const basePriceCp = base ? itemPriceCp(base, line.variant || undefined) : null
    change({ ...line, ref: ownRef(ids, nextStack, nextName, basePriceCp) })
  }

  // n5qd: a line picked by its book name ("+1 striking pick", "scroll of mending") gets
  // its runes or spell on the base item just loaded (b), then is saved once.
  async function composeNamed(b, want, isAlive) {
    setBusy(true)
    const { stack: applied, error: failure } = await applyNamed(b, want, {
      eligible: () => fetchEligible({ get: api.templatesGet, itemGameId: baseGameId }),
      apply: (item, e) => applyOne({ item, effectGameId: entryKey(e), grade: e.grade }),
      isAlive,
    })
    if (!isAlive()) return
    const { treasure: line, onChange: change } = latest.current
    const nextName = failure ? '' : want.name // a part-made item keeps its own name
    const variant = (want.spell && rankVariant(b, want.spell.rank)?.name) || line.variant
    const next = applied.map((x) => ({ ...x, version: variant || '' })) // the spell's own rank, which is this version's
    setStack(next)
    setName(nextName)
    setApplyError(failure && `Couldn't make ${want.name}. ${applyMessage(failure)}`)
    setBusy(false)
    change({
      ...line,
      variant,
      _compose: undefined,
      ref: ownRef(ids, next, nextName, itemPriceCp(b, variant || undefined)),
    })
  }

  async function startCustomize() {
    const from = latestChanges.current
    panel.current.focus()
    setCustomizing(true)
    setApplyError(null)
    setLoadFailed(false)
    const elig = await fetchEligible({ get: api.templatesGet, itemGameId: baseGameId }).catch(() => null)
    if (latestChanges.current !== from || latest.current.baseGameId !== baseGameId) return // another item, or changed elsewhere, since
    if (elig) return setEligibility(elig)
    // Non-fatal: the item still renders, with Try again in Customize's place.
    setCustomizing(false)
    setLoadFailed(true)
  }

  // A failed load hands the focus to Try again, unless the GM has moved on meanwhile.
  useEffect(() => {
    if (loadFailed && document.activeElement === panel.current) panel.current.querySelector('button')?.focus()
  }, [loadFailed])

  // spellRank is set only when applying a spell to a scroll or wand; it
  // switches pricing from additive rune grades to the holder's per-rank variant price.
  // gradePrice is the chosen /eligible grade_prices row for a graded material (76bn);
  // price is the picker's 'add' | 'replace' for it (7r9w).
  async function applyEffect(effect, grade, spellRank = null, gradePrice = null, price = undefined) {
    const form = gradePrice?.form || undefined
    const currentItem = stack.length ? stack[stack.length - 1].item : base
    // A version already chosen above the spell's own rank holds the spell at that rank (rfvm).
    const chosen = latest.current.treasure.variant || ''
    const chosenRank = versionRank(base, chosen)
    const raisedTo = spellRank != null && chosenRank > spellRank ? chosenRank : undefined
    const from = latestChanges.current
    setBusy(true)
    setApplyError(null)
    try {
      const res = await applyAtRank(
        applyOne,
        { item: currentItem, effectGameId: entryKey(effect), grade, form, price },
        raisedTo,
      )
      if (latestChanges.current !== from) throw new Error(`Could not add ${effect.name}: the item changed meanwhile. Try again.`)
      const next = [
        ...stack,
        {
          effect: { ...idsOf(effect), name: effect.name },
          applied: res.applied || effect.name, // the resolved label (e.g. "Weapon Potency (+1)")
          grade: grade ?? null,
          form: form ?? null,
          ...componentPricing(effect, grade, raisedTo ?? spellRank, gradePrice, price), // price_cp + price_mode (4den/qeai/76bn/7r9w)
          item: res.item,
          patches: res.patches,
          version: chosen,
        },
      ]
      setStack(next)
      persist(next, latest.current.name) // a name typed meanwhile stays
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
  // A scroll's or wand's spell costs what the chosen rank does ('set'). The version and
  // price save at once; the effect above then holds the spell at the new rank.
  function onVersion(i) {
    const variant = variants[i] ? variants[i].name : ''
    const versionCp = base ? itemPriceCp(base, variant || undefined) : null
    const next = priceSpells(stack, versionCp)
    setStack(next)
    setApplyError(null)
    onChange({ ...treasure, variant, ref: stack.length ? ownRef(ids, next, name, versionCp) : treasure.ref })
  }

  // The custom name belongs to the COMPOSED item (buildItemRef only persists it with
  // a modification). So when the composition empties, clear the name too — otherwise
  // the field would show a name that silently won't survive reload.
  function onRemoveLast() {
    setApplyError(null)
    const next = stack.slice(0, -1)
    const nextName = next.length ? name : ''
    setStack(next)
    if (!next.length) setName('')
    persist(next, nextName)
  }
  function onClearAll() {
    setApplyError(null)
    setStack([])
    setName('')
    persist([], '')
  }
  // A version picked elsewhere since the save changes what a scroll's or wand's spell costs.
  function takeOffRefused() {
    if (!stack.length) return onClearAll()
    const priced = priceSpells(stack, itemPriceCp(base, latest.current.treasure.variant || undefined))
    setStack(priced)
    persist(priced, name)
  }
  function onNameChange(v) {
    setName(v)
    persist(stack, v)
  }

  if (error) return <p className="error">{error}</p>
  if (!current) return <p className="muted">Loading item…</p>

  const them = refused.length > 1 ? 'these effects' : refused[0]?.name
  const needsPick = variants.length > 1 && vIndex < 0 && !disabled && !customizing && !busy && !kept
  return (
    <div className="itemcard">
      {busy && !customizing && <p className="muted" role="status">Adding {treasure._compose?.name || 'runes'}…</p>}
      <div ref={panel} className="customize-panel" tabIndex={-1} role="group" aria-label="Customize">
        {!disabled && !customizing && !busy && !kept && (loadFailed ? (
          <p className="error" role="alert" data-testid="customize-error">
            Couldn’t load what can be added to this item.{' '}
            <button type="button" className="link" onClick={startCustomize}>Try again</button>
          </p>
        ) : (
          <button type="button" className="link" data-testid="customize-item" onClick={startCustomize}>
            Customize
          </button>
        ))}
        {customizing && !eligibility && !disabled && <p className="muted" role="status">Loading what can be added…</p>}
        {applyError && (
          <p className="error" role="alert" data-testid="apply-error">
            {applyError}
          </p>
        )}
        {kept && (
          <div data-testid="refused-effects">
            {refused.map((x, i) => (
              <p key={i} className="error">{x.name} doesn’t fit this item any more: {x.reason}.</p>
            ))}
            {!disabled && (
              <p>
                The item stays as you saved it. To change it, take {them} off first.{!stack.length && name.trim() ? ' That also clears its name.' : ''}{' '}
                <button type="button" className="link" onClick={takeOffRefused}>Take off {them}</button>
              </p>
            )}
          </div>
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
      </div>
      {needsPick ? <p className="variant-hint">Choose a version below to lock this item in.</p> : null}
      <Card
        data={current}
        heading={name.trim() || undefined}
        patches={kept ? null : mergeItemPatches(stack)}
        variant={vIndex}
        onVariantChange={disabled || kept ? undefined : onVersion}
      />
    </div>
  )
}
