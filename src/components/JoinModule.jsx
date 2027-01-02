import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'
import { forgetJoin } from '../invites.js'
import { notOpen, shutBy } from '../access.js'

const GONE = 'This link doesn’t work any more: it was used or cancelled, or it’s over 14 days old. If you’ve accepted it already, the module is in your list under “Shared with you”. If not, ask for a new link.'
const say = (e) => {
  if (e?.status !== 404) return errorMessage(e)
  forgetJoin() // or this page comes back with every reload
  return GONE
}

// 65f2k: opened from a link to a module (/#join=<token>). Looking uses nothing up.
// closed: Encounter Builder isn't open to this person yet, so accepting also lets them in (04mpl.6). onShut says
// why it can't: 'bad' (the link), 'refused', 'failed', or null when it has nothing to do with the link.
export default function JoinModule({ token, closed, onShut, onOpen, onCancel }) {
  const [offer, setOffer] = useState(null)
  const [name, setName] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let alive = true
    setOffer(null)
    setError(null)
    api.lookAtInvite(token).then(
      (o) => {
        if (!alive) return
        setOffer(o)
        setName(o.name || '')
      },
      (e) => {
        if (!alive) return
        if (closed && e?.status === 404) return onShut('bad')
        setError(say(e))
      },
    )
    return () => {
      alive = false
    }
  }, [token])

  const open = (get) => async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onOpen(moduleContext(await get()))
    } catch (err) {
      if (shutBy(err) || notOpen(err)) return onShut(shutBy(err))
      if (closed && err?.status === 404) return onShut('bad')
      setError(say(err))
      setBusy(false)
    }
  }
  const owner = offer?.owner_name || 'its owner'

  return (
    <section className="join-module" data-testid="join-module">
      {!offer && !error && <p role="status">Opening the link…</p>}
      {offer?.already && (
        <>
          <h3>{offer.module_name}</h3>
          <p>{offer.already === 'owner' ? 'This link is to your own module. It still works for the person you made it for.' : 'You already have this module.'}</p>
          <p><button type="button" className="primary" disabled={busy} onClick={open(() => api.module(offer.module_id))}>Open it</button></p>
        </>
      )}
      {offer && !offer.already && (
        <form onSubmit={open(() => api.acceptInvite(token, name))}>
          <h3>{owner} invited you to “{offer.module_name}”</h3>
          <p>{offer.access === 'write' ? 'You’ll be able to read everything in it, and change its chapters, encounters and settings. To run it, make your own copy.' : 'You’ll be able to read everything in it, and make your own copy to change or run.'}</p>
          <label className="field">
            <span>Your name, as {owner} will see it</span>
            <input value={name} maxLength={80} required disabled={busy} onChange={(e) => setName(e.target.value)} />
          </label>
          <p><button type="submit" className="primary" disabled={busy || !name.trim()}>Accept</button></p>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p><button type="button" className="link" disabled={busy} onClick={onCancel}>{offer && !offer.already ? 'Not now' : 'Your modules and runs'}</button></p>
    </section>
  )
}
