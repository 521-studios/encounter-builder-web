import { useEffect, useRef, useState } from 'react'
import {
  CreatureStatBlock,
  listTemplates,
  applyTemplate,
  mergePatches,
  appliedTemplates,
  entryKey,
  parseMultipartResponse,
} from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import { idsOf, refGameId } from '../ids.js'
import { labRefWithOverrides } from '../monsterRef.js'
import { fromMonsterLab, rowName } from '../creatureHeader.js'
import { opensInLab } from '../labBase.js'
import { bookMarks } from '../bookMarks.js'
import {
  OVERRIDES_TEMPLATE_NAME,
  overridesOf,
  overridesTemplate,
  templateMods,
} from '../instanceOverrides.js'
import InstanceOverrides from './InstanceOverrides.jsx'
import OtherEditionDialog from './OtherEditionDialog.jsx'
import LabRow, { GearNotes } from './LabRow.jsx'
import { useGear } from '../useGear.js'
import { useOutsideChanges } from '../useOutsideChanges.js'
import { setCreatureText } from '../model.js'

// Apply the overrides' tweaks over `creature` as an inline template (the last layer).
// Resolves to { patches, creature }, or null when there are no tweaks.
async function applyOverrides(creature, ov) {
  const template = overridesTemplate(ov)
  if (!template || !creature) return null
  const res = await pfsrd2.applyTemplatePost(JSON.stringify({ creature, template }))
  if (!res.ok) throw new Error(`Overrides apply failed: ${res.status}`)
  return parseMultipartResponse(res)
}

// The monster stat block. A row from before Monster Lab's editor has its templates and
// stat tweaks as a derived ContentRef:
//   pristine  { entry_id, game_id }
//   derived   { base:{entry_id,game_id}, modifications:[{template_entry_id,template_game_id,template_name}…,
//               {instance_overrides}?], json:<resolved> }
//
// The applied-template stack is reconstructed on mount by re-applying the stored
// modifications, so changes are highlighted and the editor can take the row over. The
// overrides' tweaks (hzg8) always sit on top of the stack.
// `print`: on the print sheet, where links can't be followed.
//
// 94yz: a creature changes in Monster Lab's editor, which opens here, one row at a time.
// start: opens the editor once the creature has loaded: 'template' (6rxs.4) on its template search, 'edit' (6rxs.6) as
// Edit creature does.
// onEditing(open) follows the editor; onDone is for a Done after a start; onTaken: another row
// took over, so a start that hasn't opened yet is off.
let closeOpenRow = null
export default function MonsterView({ onUpdate, onOpenGear, start, moduleNote, onEditing, onDone, onTaken, ...props }) {
  const [editing, setEditing] = useState(null) // { stack, start } while the editor is open
  const [done, setDone] = useState(false) // the GM pressed Done, which went with the editor
  const active = Boolean(editing || start)
  useEffect(() => {
    if (!active) return
    const close = () => {
      setEditing(null)
      onTaken?.()
    }
    closeOpenRow?.()
    closeOpenRow = close
    return () => {
      if (closeOpenRow === close) closeOpenRow = null
    }
  }, [active]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!editing) return
    onEditing?.(true)
    return () => onEditing?.(false)
  }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps
  const closed = () => {
    setDone(!editing.start)
    setEditing(null)
    if (editing.start) onDone?.()
  }
  const inLab = Boolean(onUpdate) && !props.disabled && opensInLab(props.monster)
  return (
    <div className="monster-view">
      {editing && inLab ? (
        <LabRow monster={props.monster} stack={editing.stack} start={editing.start === 'template' ? 'template' : undefined} moduleNote={moduleNote} onUpdate={onUpdate} onOpenGear={onOpenGear} onClose={closed} />
      ) : (
        <Block {...props} onEdit={inLab ? (stack, start) => { setDone(false); setEditing({ stack, start }) } : null} start={inLab ? start : undefined} focusEdit={done} onFocused={() => setDone(false)} />
      )}
    </div>
  )
}

async function applied(creature, template) {
  const { patches, creature: after, templateData } = await applyTemplate({
    post: pfsrd2.applyTemplatePost,
    get: pfsrd2.templatesGet,
    creature,
    templateGameId: entryKey(template),
  })
  return { template, patches, creature: after, templateData }
}

// hideText: leave out a homebrew creature's own text, which is open in its box above.
function Block({ monster, onChange, disabled, print, hideText, onEdit, start, focusEdit, onFocused }) {
  const ref = monster.ref || {}
  const baseGameId = refGameId(ref)
  // h1hn.35: a Monster Lab creature is drawn from its json. Its Mods are the Lab's
  // ({kind, …}), which EB can't re-apply. h1hn.36: identity overrides (pronouns, alignment,
  // initiative note) are allowed, stored after the Lab's Mods and shown over its json.
  const lab = fromMonsterLab(ref)

  const [base, setBase] = useState(null)
  const [ready, setReady] = useState(false) // every template is back on
  const [stack, setStack] = useState([]) // [{ template:{entry_id,game_id,name}, patches, creature, templateData }]
  const [overrides, setOverrides] = useState(() => overridesOf(ref))
  const [made, setMade] = useState(null) // a Lab creature's { name (the book's), marks (null when the book's entry didn't load), templates }
  const [layer, setLayer] = useState(null) // { patches, creature } of the overrides' tweaks, or null
  const [error, setError] = useState(null)
  const [otherEdition, setOtherEdition] = useState(null) // "Monsters:3204", while its block is open
  const { changes, own } = useOutsideChanges(monster.ref)

  // Load the base creature and rebuild the applied-template stack from the ref by
  // re-applying each stored modification (N sequential /templates/apply calls per
  // open), then the overrides layer. Deliberate: re-deriving gives fresh
  // change-highlighting. The persisted ref.json is the snapshot downstream/released
  // consumers read.
  useEffect(() => {
    let alive = true
    setBase(null)
    setReady(false)
    setStack([])
    setMade(null)
    setLayer(null)
    setError(null)
    const ov = overridesOf(ref)
    setOverrides(ov)
    ;(async () => {
      try {
        // jxr8: a custom creature has no catalog id; its stat block is ref.json.
        const b = baseGameId && !lab ? await pfsrd2.entryFull(baseGameId) : ref.json
        if (!b) throw new Error('no stat block')
        if (!alive) return
        setBase(b)
        let current = b
        const rebuilt = []
        let mods = lab ? [] : templateMods(ref)
        // 9bvc: a row from before templates says Elite or Weak in `adjustment`.
        if (!lab && entryKey(ref) && ['elite', 'weak'].includes(monster.adjustment)) {
          const t = (await listTemplates({ get: pfsrd2.templatesGet, edition: b.edition })).find((x) => x.name.toLowerCase() === monster.adjustment && x.edition === b.edition)
          if (!t) throw new Error(`couldn’t find the ${monster.adjustment} template`)
          mods = [{ ...idsOf(t, { to: 'template_' }), template_name: t.name }]
        }
        for (const m of mods) {
          const ids = idsOf(m, { from: 'template_' })
          rebuilt.push(await applied(current, { ...ids, name: m.template_name || entryKey(ids) }))
          current = rebuilt.at(-1).creature
        }
        if (!alive) return
        setStack(rebuilt)
        const l = lab ? null : await applyOverrides(current, ov)
        if (!alive) return
        setLayer(l)
        setReady(true)
      } catch (e) {
        if (alive) setError(errorMessage(e))
        return
      }
      if (!lab || !baseGameId) return
      // The creature is already drawn, so without these it only goes unmarked. The book's entry is
      // the version the Lab built on: another one can differ for reasons of its own.
      const get = (id, version) => pfsrd2.entryFull(id, { version }).catch(() => null)
      const changes = templateMods(ref)
      const used = changes.filter((m) => m.kind === 'template' && entryKey(m.params))
      const [book, ...templates] = await Promise.all([get(baseGameId, ref.base?.version), ...used.map((m) => get(entryKey(m.params), m.params.version))])
      if (alive) setMade({ name: book?.name, marks: book && bookMarks(book, ref.json, changes.length === 1 && used.length ? used[0].params.name : 'Monster Lab'), templates: templates.map((t, i) => t || { name: used[i].params.name }) })
    })()
    return () => {
      alive = false
    }
    // Rebuild only when the BASE creature changes or it was changed from outside, not on our own ref writes.
  }, [baseGameId, lab ? ref.json : null, changes]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (start && ready) onEdit(stack, start)
  }, [start, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  // Once: the button is drawn again when the creature changes, and must not take the focus then.
  useEffect(() => {
    if (focusEdit && ready) onFocused()
  }, [focusEdit, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const top = stack.length ? stack[stack.length - 1].creature : base
  const current = layer?.creature || top

  const { gear } = useGear(current, monster)

  function onOverridesChange(next) {
    setOverrides(next)
    onChange({ ...monster, ref: own(labRefWithOverrides(ref, next)) })
  }

  if (error) return <p className="error">Could not load stat block: {error}</p>
  if (start) return <p className="muted" role="status">Opening the editor…</p>
  if (!current) return <p className="muted">Loading stat block…</p>

  const title = (monster.nickname || '').trim() || rowName(current.name, monster) // the row's, so an Elite's block says so
  const layers = [...stack, ...(made?.marks ? [made.marks] : []), ...(layer ? [{ template: { name: OVERRIDES_TEMPLATE_NAME }, patches: layer.patches }] : [])]
  // The gear moves items around: earlier layers' highlights follow their items.
  const groups = gear
    ? [...(gear.remap(mergePatches(layers)) || []), ...(mergePatches([{ template: { name: 'Equipment' }, patches: gear.patches }]) || [])]
    : mergePatches(layers)
  const shown = gear?.creature || current
  // lkvo2: the block leaves a creature's own text open, with no heading, only when it is named as the block's title is.
  // One renamed in the Lab keeps the book's name on it.
  const sections = (hideText ? setCreatureText(shown, '') : shown).sections?.map((s) => (s?.name && [base.name, made?.name].includes(s.name) ? { ...s, name: title } : s))

  return (
    <>
      {onEdit && (
        <button key={String(ready)} type="button" className="edit-creature" disabled={!ready} autoFocus={focusEdit && ready} onClick={() => onEdit(stack)}>
          Edit creature
        </button>
      )}
      {!disabled && !onEdit && lab && <InstanceOverrides overrides={overrides} onChange={onOverridesChange} />}
      {made && !made.marks && <p className="muted">The book’s entry didn’t load, so changes aren’t marked.</p>}
      <GearNotes notes={gear?.notes} />
      <div className="statblock">
        <CreatureStatBlock
          data={{ ...shown, name: title, sections }}
          patches={groups?.length ? groups : null}
          appliedTemplates={made?.templates.length ? made.templates : appliedTemplates(stack)}
          onLoadMonster={print ? undefined : setOtherEdition}
          get={print ? undefined : pfsrd2.templatesGet}
          imageBaseUrl="/api/pfsrd2/images"
          openSections={print}
        />
      </div>
      {otherEdition && <OtherEditionDialog id={otherEdition} onOpen={setOtherEdition} onClose={() => setOtherEdition(null)} />}
    </>
  )
}
