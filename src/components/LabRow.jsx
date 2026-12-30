import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { applyTemplate, entryKey, listTemplates } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import { fromMonsterLab } from '../creatureHeader.js'
import { EditionContext } from '../edition.js'
import { loadoutIndex } from '../gearCascade.js'
import { baseIds, idsOf, refGameId } from '../ids.js'
import { useGear } from '../useGear.js'
import { overridesOf } from '../instanceOverrides.js'
import { homebrewRecord } from '../labBase.js'
import { labSession } from '../labSession.js'
import { isCustomRef } from '../model.js'
import { oldRowRecord } from '../oldRow.js'
import { anyHeld, anyStalled, holdUnsaved, subscribeFlush } from '../store/store.js'

const NO_STEPS = []

// What the editor needs to open on a row: the record (kept with the row, or made from an
// older row's templates and tweaks) and the finished creature the row stands for now.
async function prepare(monster, stack, edition) {
  const ref = monster.ref || {}
  const baseId = refGameId(ref)
  if (isCustomRef(ref)) return { ...homebrewRecord(monster, edition), rest: overridesOf(ref) || {}, snapshot: ref.json }
  const kept = monster.lab_record
  // A record kept before entry ids has only a game_id, which another entry can share.
  if (kept) return { value: { ...kept, base: { ...baseIds(ref), ...kept.base } }, rest: overridesOf(ref) || {}, snapshot: ref.json || (await pfsrd2.entryFull(baseId)) }
  const base = await pfsrd2.entryFull(baseId)
  const templates = await listTemplates({ get: pfsrd2.templatesGet, edition: base.edition })
  const { record, overrides } = oldRowRecord({ monster, base, stack, templates })
  let was = ref.json // the Lab says which numbers it makes differently
  let adjusted = null
  if (!was && ['elite', 'weak'].includes(monster.adjustment)) {
    const { params } = record.steps[0]
    adjusted = { ...idsOf(params), name: params.name }
    was = (await applyTemplate({ post: pfsrd2.applyTemplatePost, get: pfsrd2.templatesGet, creature: base, templateGameId: entryKey(params) })).creature
  }
  return { value: record, rest: overrides || {}, snapshot: was || base, was, adjusted }
}

// 94yz: Monster Lab's editor in a creature's row (521-architect labs.md section 4). The Lab
// changes the stat block; the pronouns, the initiative note and the equipment stay here.
// Every change saves as it's made, and Done only closes.
// stack: the applied templates of a row from before the editor, as MonsterView has them.
// start: 'template' opens it on the template search. moduleNote: said first, in a run.
// onUpdate(fn): changes the row, see labSession. onOpenGear(i, add): opens the equipment list.
export default function LabRow({ monster, stack, start, moduleNote, onUpdate, onOpenGear, onClose }) {
  const [opened, setOpened] = useState(null) // { Lab, value, was, snapshot, session }
  const [identity, setIdentity] = useState(null)
  const [error, setError] = useState(null)
  const edition = useContext(EditionContext)
  const latest = useRef(onUpdate)
  latest.current = onUpdate
  // A change made just before Done may still be on its way into this row.
  const held = useSyncExternalStore(subscribeFlush, anyHeld)
  const stalled = useSyncExternalStore(subscribeFlush, anyStalled) // maybe since before this row opened
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!held) setStarted(true) // in an effect, so the row's own change is in this render too
  }, [held])

  useEffect(() => {
    if (!started) return
    let alive = true
    Promise.all([import('../labEditor.js'), prepare(monster, stack, edition)])
      .then(([{ default: Lab }, p]) => {
        if (!alive) return
        // Still called once the row has closed: a change can finish after that.
        const showIdentity = () => setIdentity({ pronouns: '', initiative: '', alignment: '', ...session.identity() })
        const session = labSession({ ...p, monster, update: (...args) => latest.current(...args), hold: holdUnsaved, onUndone: showIdentity })
        setOpened({ Lab, session, ...p })
        showIdentity()
      })
      .catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [started]) // eslint-disable-line react-hooks/exhaustive-deps -- read once, as the editor reads its value

  // 40s65: the button that opened it is gone. The template search takes the focus itself.
  // A ref, as the Lab shows its children only once it has the creature.
  const shown = useCallback((el) => {
    if (!el || document.activeElement !== document.body) return
    const touch = window.matchMedia?.('(pointer: coarse)').matches // Done there: a field would open the keyboard
    el.closest('.lab')?.querySelector(touch ? '.bar .primary' : '.bar input')?.focus()
  }, [])

  const { gear, docs } = useGear(opened && opened.session.creature(), monster)

  if (error) {
    return (
      <p className="error" role="alert">
        Couldn’t open the editor: {error} <button type="button" onClick={onClose}>Close</button>
      </p>
    )
  }
  if (!opened) {
    return (
      <>
        {stalled && <Stalled />}
        <p className="muted">
          <span role="status">{started ? 'Opening the editor…' : 'Finishing your last change…'}</span> <button type="button" onClick={onClose}>Close</button>
        </p>
      </>
    )
  }

  const { Lab, value, was, session } = opened
  const field = (name, props) => (
    <input
      aria-label={name}
      placeholder={name}
      value={identity[name]}
      onChange={(e) => {
        setIdentity({ ...identity, [name]: e.target.value })
        session.setIdentity({ [name]: e.target.value })
      }}
      {...props}
    />
  )
  return (
    <Lab
      value={value}
      was={was}
      gear={{ steps: gear?.steps || NO_STEPS, onOpen: (entry) => onOpenGear(entry ? loadoutIndex(entry, docs?.items || []) : -1, !entry) }}
      onChange={session.onChange}
      onRefused={session.onRefused}
      onClose={onClose}
      start={start}
    >
      {stalled && <Stalled />}
      {moduleNote && <p className="muted" data-testid="module-note">{moduleNote}</p>}
      <div className="lab-identity" ref={shown}>
        {field('pronouns')}
        {field('initiative', { placeholder: 'initiative, e.g. Stealth +9' })}
        {opened.rest.alignment && field('alignment')}
      </div>
      {!moduleNote && fromMonsterLab(monster.ref) && !monster.lab_record && <p className="mute" data-testid="lab-local-note">Changes here stay in this encounter.</p>}
      <GearNotes notes={gear?.notes} />
    </Lab>
  )
}

const Stalled = () => (
  <p className="error" role="alert" data-testid="lab-failing">
    Monster Lab isn’t answering, so your latest changes aren’t saved yet. Keep this page open: the editor keeps trying.
  </p>
)

export function GearNotes({ notes }) {
  if (!notes?.length) return null
  return (
    <ul className="muted gear-notes" data-testid="gear-notes">
      {notes.map((n, i) => (
        <li key={i}>{n}</li>
      ))}
    </ul>
  )
}
