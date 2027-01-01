import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { SIGNED_OUT_NOTE } from '../auth/sso.js'
import Examples from './Examples.jsx'

// The first screen for someone who isn't signed in. Example modules can be read from here (r8kxw).
// back: they came from one, so the keyboard starts at the list.
export default function SignedOut({ joining, back, note, onSignIn, onQuick, onOpen, onCopy }) {
  const [examples, setExamples] = useState([])
  useEffect(() => {
    let alive = true
    api.examples().then((ms) => alive && setExamples(ms || []), (e) => console.warn('example modules:', e))
    return () => {
      alive = false
    }
  }, [])
  return (
    <>
      <div className="signin">
        {joining && <p>Someone has shared a module with you. Sign in to open it. New here? Make your account, then open this link again.</p>}
        <button className="primary" onClick={onSignIn}>Sign in</button>
        <button className="link" onClick={onQuick}>Use without signing in</button>
        {note && <p className="signin-note" role="status">{SIGNED_OUT_NOTE}</p>}
        <p className="signin-note">
          No account needed — build an encounter with the full Pathfinder 2e bestiary and stat blocks.
          Your work is saved in this browser.
        </p>
      </div>
      {!joining && <Examples examples={examples} focus={back} onOpen={onOpen} onCopy={onCopy} />}
    </>
  )
}
