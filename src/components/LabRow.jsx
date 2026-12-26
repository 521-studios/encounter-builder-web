import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { applyTemplate, listTemplates } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import { fromMonsterLab } from '../creatureHeader.js'
import { loadoutIndex } from '../gearCascade.js'
import { useGear } from '../useGear.js'
import { overridesOf } from '../instanceOverrides.js'
import { labSession } from '../labSession.js'
import { oldRowRecord } from '../oldRow.js'
import { anyHeld, holdUnsaved, subscribeFlush } from '../store/store.js'

const NO_STEPS = []

// What the editor needs to open on a row: the record (kept with the row, or made from an
// older row's templates and tweaks) and the finished creature the row stands for now.
async function prepare(monster, stack) {
  const ref = monster.ref || {}
  const baseId = ref.base?.game_id || ref.game_id
  const kept = monster.lab_record
  if (kept) return { value: kept, rest: overridesOf(ref) || {}, snapshot: ref.json || (await pfsrd2.entryFull(baseId)) }
  const base = await pfsrd2.entryFull(baseId)
  const templates = await listTemplates({ get: pfsrd2.templatesGet, edition: base.edition })
  const { record, overrides } = oldRowRecord({ monster, base, stack, templates })
  let was = ref.json // the Lab says which numbers it makes differently
  let adjusted = null
  if (!was && ['elite', 'weak'].includes(monster.adjustment)) {
    const { game_id, name } = record.steps[0].params
    adjusted = { game_id, name }
    was = (await applyTemplate({ post: pfsrd2.applyTemplatePost, get: pfsrd2.templatesGet, creature: base, templateGameId: game_id })).creature
  }
  return { value: record, rest: overrides || {}, snapshot: was || base, was, adjusted }
}

// 94yz: Monster Lab's editor in a creature's row (521-architect labs.md section 4). The Lab
// changes the stat block; the pronouns, the initiative note and the equipment stay here.
// Every change saves as it's made, and Done only closes.
// stack: the applied templates of a row from before the editor, as MonsterView has them.
// onUpdate(fn): changes the row, see labSession. onOpenGear(i, add): opens the equipment list.
export default function LabRow({ monster, stack, onUpdate, onOpenGear, onClose }) {
  const [opened, setOpened] = useState(null) // { Lab, value, was, snapshot, session }
  const [identity, setIdentity] = useState(null)
  const [error, setError] = useState(null)
  const [failing, setFailing] = useState(false) // Monster Lab hasn't answered several tries in a row
  const latest = useRef(onUpdate)
  latest.current = onUpdate
  // A change made just before Done may still be on its way into this row.
  const held = useSyncExternalStore(subscribeFlush, anyHeld)
  const [started, setStarted] = useState(false)
  useEffect(() => {
    if (!held) setStarted(true) // in an effect, so the row's own change is in this render too
  }, [held])

  useEffect(() => {
    if (!started) return
    let alive = true
    Promise.all([import('../labEditor.js'), prepare(monster, stack)])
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
      <p className="muted">
        <span role="status">{started ? 'Opening the editor…' : 'Finishing your last change…'}</span> <button type="button" onClick={onClose}>Close</button>
      </p>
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
      onChange={(record) => {
        setFailing(Boolean(record.failing)) // its reason is raw, so it isn't shown
        return session.onChange(record)
      }}
      onRefused={() => {
        setFailing(false)
        session.onRefused()
      }}
      onClose={onClose}
    >
      {failing && <p className="error" role="alert" data-testid="lab-failing">Monster Lab isn’t answering, so your latest changes aren’t saved yet. Keep this page open: the editor keeps trying.</p>}
      <div className="lab-identity">
        {field('pronouns')}
        {field('initiative', { placeholder: 'initiative, e.g. Stealth +9' })}
        {opened.rest.alignment && field('alignment')}
      </div>
      {fromMonsterLab(monster.ref) && !monster.lab_record && <p className="mute" data-testid="lab-local-note">Changes here stay in this encounter.</p>}
      <GearNotes notes={gear?.notes} />
    </Lab>
  )
}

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
