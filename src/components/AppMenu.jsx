import { useEffect, useRef, useState } from 'react'
import { config } from '../config.js'

// srpk: the app menu every 521 app carries, as Let's Roll's (_navigation_bar.html.erb).
// The rows open each app's home page in the same environment as this build's lets-roll.
const env = /\.staging\./.test(config.letsRollUrl || '') ? '.staging' : ''
export const MONSTER_LAB = `https://monsterlab${env}.521studios.com`
const APPS = [
  ['lets-roll', "Let's Roll", null, `https://lets-roll${env}.521studios.com`],
  ['encounter-builder', 'Encounter Builder', '(Alpha)', `https://encounters${env}.521studios.com`],
  ['party-treasure', 'Party Treasure', '(Alpha)', `https://party-treasure${env}.521studios.com`],
  ['monster-lab', 'Monster Lab', '(Alpha)', MONSTER_LAB],
  ['rules-reference', 'Rules Reference', '(Beta)', `https://display.pfsrd2${env}.521studios.com`],
]
const HERE = 'Encounter Builder'

// accountURL: null where the environment has no account page. can(app): whether this person sees it (04mpl.6).
export default function AppMenu({ accountURL = null, can }) {
  const menu = useRef(null)
  const shown = APPS.filter(([id, name]) => name === HERE || can(id))
  const [kept, setKept] = useState(null) // while it's open, the rows it opened with: none moves under the pointer
  useEffect(() => {
    const close = (e) => {
      const el = menu.current
      if (!el?.open) return
      if (e.type === 'keydown') {
        if (e.key !== 'Escape') return
        el.querySelector('summary').focus()
      } else if (el.contains(e.target)) return
      el.open = false
    }
    const events = ['click', 'focusin', 'keydown']
    events.forEach((t) => document.addEventListener(t, close))
    return () => events.forEach((t) => document.removeEventListener(t, close))
  }, [])

  return (
    <details className="app-menu" ref={menu} data-testid="app-menu" onToggle={(e) => setKept(e.currentTarget.open ? shown : null)}>
      <summary aria-label={`${HERE} (Alpha), switch app`}>
        <h1>{HERE}&nbsp;<span className="release-tag">(Alpha)</span></h1>
        <span className="app-menu-caret" aria-hidden="true">▼</span>
      </summary>
      <ul>
        {(kept || shown).map(([, name, tag, url]) => (
          <li key={name}>
            <a href={url} aria-current={name === HERE ? 'page' : undefined}>
              <span className="app-menu-check" aria-hidden="true">{name === HERE ? '✓' : ''}</span>
              <span>{name}{tag && <>&nbsp;<span className="release-tag">{tag}</span></>}</span>
            </a>
          </li>
        ))}
        {accountURL && (
          <li className="app-menu-sep">
            <a href={accountURL}><span className="app-menu-check" />Your account</a>
          </li>
        )}
      </ul>
    </details>
  )
}
