import { useEffect, useRef, useState } from 'react'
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

// A module's name, and the book it's printed in (its rows' pages refer to it).
// Each saves on blur; the PUT replaces both, so saves run one at a time and each
// sends the latest of both fields.
export function ModuleFields({ module, onChange, fresh }) {
  const [value, setValue] = useState({ name: module.name, book: module.source?.name || '' })
  const [error, setError] = useState(null)
  const latest = useRef(null)
  latest.current = value
  const saved = useRef(module)
  const queue = useRef(Promise.resolve())
  const nameRef = useRef(null)
  useEffect(() => {
    if (!fresh) return
    nameRef.current.focus() // a new module opens with its name ready to type over
    nameRef.current.select()
  }, [fresh])

  const save = () => {
    queue.current = queue.current.then(async () => {
      const name = latest.current.name.trim()
      const book = latest.current.book.trim()
      const was = saved.current
      if (!name || (name === was.name && book === (was.source?.name || ''))) return
      setError(null)
      try {
        saved.current = moduleContext(await api.updateModule(was.moduleId, { name, source: book ? { ...was.source, name: book } : null }))
        onChange(saved.current)
      } catch (e) {
        setError(errorMessage(e))
      }
    })
  }
  const field = (key) => ({
    value: value[key],
    maxLength: 200,
    onChange: (e) => setValue({ ...value, [key]: e.target.value }),
    onBlur: save,
    onKeyDown: (e) => e.key === 'Enter' && save(),
  })
  return (
    <div className="module-fields">
      <label className="field">
        <span>Name</span>
        <input aria-label="module name" ref={nameRef} {...field('name')} />
      </label>
      {!value.name.trim() && <p className="error" role="alert">Name is required.</p>}
      <label className="field">
        <span>Book</span>
        <input aria-label="book" placeholder="The book this module is printed in" {...field('book')} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  )
}
