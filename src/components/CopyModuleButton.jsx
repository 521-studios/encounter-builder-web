import { useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'

// 65f2k: a module shared to read becomes the caller's own, then opens.
export default function CopyModuleButton({ moduleId, name, primary = false, onCopied }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const copy = async () => {
    setBusy(true)
    setError(null)
    try {
      onCopied(moduleContext(await api.copyModule(moduleId)))
    } catch (e) {
      setError(`Couldn’t make a copy: ${errorMessage(e)}`)
      setBusy(false)
    }
  }
  return (
    <>
      {error && <span className="error" role="alert">{error}</span>}
      <button type="button" className={primary ? 'primary' : undefined} data-testid="copy-module" aria-label={busy ? undefined : `Make my own copy of ${name}`} disabled={busy} onClick={copy}>
        {busy ? 'Copying…' : 'Make my own copy'}
      </button>
    </>
  )
}
