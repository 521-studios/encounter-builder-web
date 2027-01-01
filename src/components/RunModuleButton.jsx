import { useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { runContext } from '../context.js'
import { lineageOf } from '../adapted.js'
import { store } from '../store/store.js'

// pmib.1: Devon couldn't find how to start a run (it was only on the landing list).
// On the module's title bar: start a run of it, then open the run (create, then open).
export default function RunModuleButton({ module, onStarted }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const start = async () => {
    setBusy(true)
    setError(null)
    try {
      const { name, source } = store.module.pending(module.id) || module
      await store.module.flush(module.id) // the run is named after the saved module
      onStarted(runContext(await api.createRun(module.moduleId), name, source, lineageOf(module)))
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
