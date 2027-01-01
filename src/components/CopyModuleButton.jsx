import { useEffect, useRef, useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'

// The newest copy of a module among the caller's own, or null.
export const copyOf = (modules, moduleId) =>
  modules.filter((m) => m.copied_from === moduleId).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0] || null

// 65f2k: a module shared to read becomes the caller's own, then opens. Someone who has a
// copy is offered that first; another one is how they get the owner's later changes.
// have: their copy, or null; left out, it's looked up.
// onCopy(moduleId): pressed while signed out (r8kxw). auto(): whether they pressed it, then signed in.
export default function CopyModuleButton({ moduleId, name, have, primary = false, auto, onOpen, onCopy }) {
  const [found, setFound] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const here = useRef(false) // gone elsewhere meanwhile: the copy waits in their list
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  const copy = async () => {
    if (onCopy) return onCopy(moduleId)
    setBusy(true)
    setError(null)
    try {
      const made = await api.copyModule(moduleId)
      if (here.current) onOpen(moduleContext(made))
    } catch (e) {
      setError(`Couldn’t make a copy: ${errorMessage(e)}`)
      setBusy(false)
    }
  }
  const lookUp = have === undefined && !onCopy
  useEffect(() => {
    if (!lookUp) return
    let alive = true
    api.modules().then(
      (all) => {
        if (!alive) return
        const had = copyOf(all || [], moduleId)
        setFound(had)
        if (auto?.() && !had) copy() // someone who has a copy is offered it, as ever
      },
      () => alive && setFound(null),
    )
    return () => {
      alive = false
    }
  }, [lookUp, moduleId])
  const mine = lookUp ? found : have ?? null
  if (mine === undefined) return null // or a quick press would make a second copy

  const main = primary ? 'primary' : undefined
  const says = mine ? 'Make another copy' : 'Make my own copy'
  return (
    <>
      {error && <span className="error" role="alert">{error}</span>}
      {mine && (
        <button type="button" className={main} data-testid="open-copy" aria-label={`Open my copy of ${name}`} disabled={busy} onClick={() => onOpen(moduleContext(mine))}>
          Open my copy
        </button>
      )}
      <button type="button" className={mine ? 'link' : main} data-testid="copy-module" aria-label={busy ? undefined : `${says} of ${name}`} disabled={busy} onClick={copy}>
        {busy ? 'Copying…' : says}
      </button>
    </>
  )
}
