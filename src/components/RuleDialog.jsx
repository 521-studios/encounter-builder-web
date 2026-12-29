import { useEffect, useState } from 'react'
import { ConditionCard, SkillCard, SpellCard, entryKey } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { errorMessage } from '../api/errors.js'
import ReadDialog from './ReadDialog.jsx'

const CARDS = { Conditions: ConditionCard, Spells: SpellCard, Skills: SkillCard }

// hvag7: the spell, condition or skill a stat block names, to read in place. `link` is
// what the library's onOpenLink gives: { 'game-obj', aonid, name, entry_id?, game_id? }.
// Two printings can share an AoN id; then the GM picks one.
export default function RuleDialog({ link, onClose }) {
  const [picked, setPicked] = useState(() => entryKey(link)) // the id to load, once known
  const [choices, setChoices] = useState(null)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    let alive = true
    const load = async () => {
      if (picked) {
        const full = await pfsrd2.entryFull(picked)
        if (alive) setData(full)
        return
      }
      const r = await pfsrd2.entryByAonid(link['game-obj'], link.aonid)
      if (!alive) return
      if (r.matches) setChoices(r.matches.map((m) => m.entry))
      else setPicked(entryKey(r.entry))
    }
    load().catch((e) => alive && setError(errorMessage(e)))
    return () => {
      alive = false
    }
  }, [link, picked])
  const Card = CARDS[link['game-obj']]
  const choosing = choices && !picked
  return (
    <ReadDialog label={link.name} what={link.name} data={data || choosing} error={error} onClose={onClose}>
      {choosing ? (
        <div className="challenge-type-grid">
          <p>{link.name} is printed in more than one book:</p>
          {choices.map((e) => (
            <button key={entryKey(e)} type="button" className="challenge-type" onClick={() => setPicked(entryKey(e))}>
              {e.name} ({[e.source, e.edition].filter(Boolean).join(', ')})
            </button>
          ))}
        </div>
      ) : (
        <div className="statblock"><Card data={data} /></div>
      )}
    </ReadDialog>
  )
}
