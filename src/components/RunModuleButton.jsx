import { useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { runContext } from '../context.js'

// pmib.1: Devon couldn't find how to start a run (it was only on the landing list).
// On the module's title bar: start a run of it, then open the run (create, then open).
export default function RunModuleButton({ module, onStarted }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      onStarted(runContext(await api.createRun(module.moduleId), module.name, module.source))
    } catch (e) {
      setError(`Couldn’t start a run: ${errorMessage(e)}`)
      setBusy(false)
    }
  }
  return (
    <>
      {error && <span className="error" role="alert">{error}</span>}
      <button type="button" className="primary" data-testid="run-module" disabled={busy} onClick={start}>
        Run this module
      </button>
    </>
  )
}
