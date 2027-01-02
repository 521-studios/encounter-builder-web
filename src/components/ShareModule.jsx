import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { inviteURL } from '../invites.js'
import { access as visibility } from '../access.js'

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })

// 65f2k: the owner's Share button and its box: who can open the module, and a link for one more.
const CAN = { read: 'can read it', write: 'can change it' }
// r8kxw: in an example module, what they write is published too (the Architect's words).
const OPEN_WARNING = 'This module is open to everyone. What they write is published too, for anyone to use and sell. Ask them first.'

export default function ShareModule({ module }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" data-testid="share-module" onClick={() => setOpen(true)}>Share</button>
      {open && <ShareBox module={module} onClose={() => setOpen(false)} />}
    </>
  )
}

function ShareBox({ module, onClose }) {
  const box = useRef(null)
  const linkField = useRef(null)
  const nameField = useRef(null)
  const pressed = useRef(null)
  const [data, setData] = useState(null) // { owner_name, members, invites }
  const [name, setName] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [access, setAccess] = useState('read')
  const [made, setMade] = useState(null) // { id, url, name, expires_at }: shown this once
  const [copied, setCopied] = useState('') // what became of Copy link
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [openToAll, setOpenToAll] = useState(null)
  useEffect(() => { visibility.openToAll().then(setOpenToAll) }, [])
  const id = module.moduleId

  const load = async () => {
    const d = await api.sharing(id)
    setData(d)
    return d
  }
  useEffect(() => {
    box.current.showModal()
    nameField.current.focus() // not Close, which comes first
    load().then((d) => setOwnerName((was) => was || d.owner_name || ''), (e) => setError(errorMessage(e)))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!made) return
    linkField.current?.focus()
    linkField.current?.select()
  }, [made])

  // The button or field just used was disabled or has gone, which drops the focus.
  useEffect(() => {
    if (busy || !data || document.activeElement !== document.body) return
    const was = pressed.current
    ;(was?.isConnected && !was.disabled ? was : nameField.current).focus()
  }, [busy, data])

  const act = async (fn) => {
    pressed.current = document.activeElement
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(errorMessage(e))
    }
    // After a failure too: a link that can't be cancelled is one someone has just used.
    await load().catch((e) => setError((was) => was || errorMessage(e)))
    setBusy(false)
  }
  const invite = (e) => {
    e.preventDefault()
    act(async () => {
      const inv = await api.invite(id, name, ownerName, access)
      setMade({ id: inv.id, url: inviteURL(window.location.origin, inv.token), name: inv.name, expires_at: inv.expires_at })
      setCopied('')
      setName('')
      setAccess('read')
    })
  }
  const copyLink = () =>
    navigator.clipboard.writeText(made.url).then(() => setCopied('Copied.'), () => {
      linkField.current?.focus()
      linkField.current?.select()
      setCopied('Couldn’t copy. The link is selected: copy it yourself.')
    })

  return (
    <dialog ref={box} className="challenge-dialog edition-dialog share-dialog" aria-labelledby="share-title" onCancel={(e) => busy && e.preventDefault() /* a link being made would be lost */} onClose={onClose}>
      <div className="edition-dialog-bar">
        <h3 id="share-title">Share “{module.name}”</h3>
        <button type="button" className="link" disabled={busy} onClick={() => box.current.close()}>Close</button>
      </div>
      <p>People you invite can read all of it, your GM notes too. Let them change it and they can also add, change and delete its chapters, encounters and pictures. Only you can invite people, run it or delete it. Only share what you have the right to share. People you invite can make their own copy, and share that.</p>

      <form onSubmit={invite}>
        <label className="field">
          <span>Who is it for?</span>
          <input ref={nameField} value={name} maxLength={80} required disabled={busy} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Your name, as they’ll see it</span>
          <input value={ownerName} maxLength={80} required disabled={busy} onChange={(e) => setOwnerName(e.target.value)} />
        </label>
        <label className="field">
          <span>What can they do?</span>
          <select value={access} disabled={busy} onChange={(e) => setAccess(e.target.value)}>
            <option value="read">Read it</option>
            <option value="write">Read and change it</option>
          </select>
        </label>
        {openToAll === false && <p>Encounter Builder isn’t open to everyone yet. Whoever accepts this can usually get into it too.</p>}
        {module.open && access === 'write' && <p className="error" role="alert">{OPEN_WARNING}</p>}
        <button type="submit" className="primary" disabled={busy || !data || !name.trim() || !ownerName.trim()}>Make a link</button>
      </form>

      {made && (
        <div className="share-link">
          <p>Send this link to {made.name}. Whoever opens it first gets in, and it works once. It lasts until {day(made.expires_at)}, and we can’t show it again.</p>
          <div className="share-link-row">
            <input ref={linkField} readOnly data-report-hide aria-label={`link for ${made.name}`} value={made.url} />
            <button type="button" onClick={copyLink}>Copy link</button>
          </div>
          <p role="status" className="muted">{copied}</p>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {data && data.members.length + data.invites.length > 0 && (
        <>
          <h4>People you’ve invited</h4>
          <ul className="share-list">
            {data.members.map((m) => (
              <li key={m.id}>
                <span>{m.name} <span className="muted">{CAN[m.access]}, since {day(m.joined_at)}</span></span>
                <button type="button" className="link" disabled={busy} aria-label={`${m.access === 'write' ? 'Only let them read' : 'Let them change it'}: ${m.name}`}
                  onClick={() => (m.access === 'write' || !module.open || window.confirm(OPEN_WARNING)) && act(() => api.setMemberAccess(id, m.id, m.access === 'write' ? 'read' : 'write'))}>
                  {m.access === 'write' ? 'Only let them read' : 'Let them change it'}
                </button>
                <button type="button" className="link danger" disabled={busy} aria-label={`Remove ${m.name}`}
                  onClick={() => window.confirm(`Remove ${m.name}? They can’t open it any more. Copies they’ve made stay.`) && act(() => api.removeMember(id, m.id))}>
                  Remove
                </button>
              </li>
            ))}
            {data.invites.map((i) => (
              <li key={i.id}>
                <span>{i.name} <span className="muted">{CAN[i.access]} once they open their link, which lasts until {day(i.expires_at)}</span></span>
                <button type="button" className="link danger" disabled={busy} aria-label={`Cancel the link for ${i.name}`} onClick={() => act(() => api.cancelInvite(id, i.id).then(() => setMade((l) => (l?.id === i.id ? null : l))))}>
                  Cancel link
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </dialog>
  )
}
