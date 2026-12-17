import { useState } from 'react'
import { api } from '../api/client.js'
import { errorMessage } from '../api/errors.js'
import { moduleContext } from '../context.js'

// gql1.1: the page an element is printed on. The book is the module's (its
// settings page), so a row carries only the page. Read-only once released.
export function pageSource(source, value) {
  const n = parseInt(value, 10)
  if (n > 0) return { ...source, page: n }
  return source?.name ? { name: source.name } : null
}

export default function PageCite({ source, onChange, disabled, label }) {
  const page = source?.page || ''
  if (disabled) return page ? <span className="page-cite muted">p. {page}</span> : null
  return (
    <label className="page-cite muted" title="Page in the book">
      p.
      <input type="number" min="1" inputMode="numeric" aria-label={`${label} page`} value={page} onChange={(e) => onChange(pageSource(source, e.target.value))} />
    </label>
  )
}

// The book a module is printed in; its rows' pages refer to it. Saved on blur.
export function ModuleBook({ module, onChange }) {
  const [book, setBook] = useState(module.source?.name || '')
  const [error, setError] = useState(null)
  const save = async () => {
    const name = book.trim()
    if (name === (module.source?.name || '')) return
    setError(null)
    try {
      onChange(moduleContext(await api.updateModule(module.moduleId, { name: module.name, source: name ? { ...module.source, name } : null })))
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <p className="module-book">
      <label>
        Book{' '}
        <input aria-label="book" value={book} maxLength={200} placeholder="The book this module is printed in" onChange={(e) => setBook(e.target.value)} onBlur={save} />
      </label>
      {error && <span className="error" role="alert"> {error}</span>}
    </p>
  )
}
