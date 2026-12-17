import { useEffect, useState } from 'react'
import { Markdown } from '@521studios/pfsrd2-display'
import { pfsrd2 } from '../api/pfsrd2.js'
import { gameIdOf } from '../model.js'

// 2jz3: what a creature's carried items let it do, under its stat block, because
// "GMs forget to use items ALL THE TIME" (Devon). The source is the creature's
// loadout; a composed item (a wand with its spell) carries its resolved record in
// ref.json, and a catalog item is fetched by game_id.
const ACTIONS = { 'One Action': '◆', 'Two Actions': '◆◆', 'Three Actions': '◆◆◆', Reaction: '⟲', 'Free Action': '◇' }
const FIELDS = [
  ['frequency', 'Frequency'],
  ['trigger', 'Trigger'],
  ['requirement', 'Requirements'],
  ['effect', 'Effect'],
  ['critical_success', 'Critical Success'],
  ['success', 'Success'],
  ['failure', 'Failure'],
  ['critical_failure', 'Critical Failure'],
]

export function itemActivations(item) {
  return (item?.stat_block?.statistics?.abilities || []).filter((a) => a.subtype === 'activation')
}

export default function ItemAbilities({ loadout, api = pfsrd2 }) {
  const items = (loadout || []).filter(gameIdOf)
  const [fetched, setFetched] = useState({})
  const idsKey = [...new Set(items.filter((it) => !it.ref?.json?.stat_block).map(gameIdOf))].sort().join(',')

  useEffect(() => {
    let alive = true
    for (const id of idsKey ? idsKey.split(',') : []) {
      if (fetched[id]) continue
      api
        .entryFull(id)
        .then((e) => alive && setFetched((f) => ({ ...f, [id]: e })))
        .catch(() => {}) // the loadout's own card shows the load error
    }
    return () => {
      alive = false
    }
  }, [idsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const rows = items.flatMap((it) => {
    const rec = it.ref?.json?.stat_block ? it.ref.json : fetched[gameIdOf(it)]
    return itemActivations(rec).map((a, i) => ({ key: `${it._key || gameIdOf(it)}:${i}`, item: rec.name, a }))
  })
  if (!rows.length) return null

  return (
    <div className="item-abilities" data-testid="item-abilities">
      <div className="item-abilities-head">Item abilities</div>
      {rows.map(({ key, item, a }) => {
        const action = ACTIONS[a.action_type?.name]
        const how = (a.activation_types || []).map((t) => t.value).join(', ') || a.activation_time
        const traits = (a.traits || []).map((t) => t.name).filter(Boolean)
        return (
          <div className="item-ability" data-testid="item-ability" key={key}>
            <strong>{item}</strong> {a.activation_name || a.name}
            {action && (
              <span className="item-ability-action" aria-label={a.action_type.name}>
                {' '}
                {action}
              </span>
            )}
            {traits.length > 0 && ` (${traits.join(', ')})`}
            {how && ` ${how}`}
            {FIELDS.filter(([k]) => a[k]).map(([k, label]) => (
              <span key={k}>
                ; <strong>{label}</strong> <Markdown text={String(a[k])} />
              </span>
            ))}
          </div>
        )
      })}
    </div>
  )
}
