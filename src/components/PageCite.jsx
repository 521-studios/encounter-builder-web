import { useEffect, useRef, useState } from 'react'
import { moduleContext } from '../context.js'
import { store, modKey } from '../store/store.js'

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
// The PUT replaces both, so every edit sends both; while the name is blank the
// saved one goes instead, so a book edit isn't lost.
export function ModuleFields({ module, onChange, onSaved, onSaveError, fresh, disabled }) {
  const [value, setValue] = useState(() => {
    const { name, source } = store.module.pending(module.id) || module // reopened before its save landed
    return { name, book: source?.name || '' }
  })
  const nameRef = useRef(null)
  useEffect(() => {
    if (!fresh) return
    nameRef.current.focus()
    nameRef.current.select()
  }, [fresh])
  useEffect(() => () => store.module.flush(module.id), [module.id])

  const commit = (fields) => {
    const next = { ...value, ...fields }
    setValue(next)
    const name = next.name.trim() || module.name
    const book = next.book.trim()
    store.module.edit(module.id, { name, source: book ? { ...module.source, name: book } : null }, {
      onSaved: (m) => {
        onChange(moduleContext(m))
        onSaved?.({ id: modKey(module.id) })
      },
      onError: () => onSaveError?.(`module “${name}”`, modKey(module.id)),
    })
  }
  return (
    <div className="module-fields">
      <label className="field">
        <span>Name</span>
        <input aria-label="module name" ref={nameRef} value={value.name} maxLength={200} disabled={disabled} onChange={(e) => commit({ name: e.target.value })} />
      </label>
      {!value.name.trim() && <p className="error" role="alert">Name is required.</p>}
      <label className="field">
        <span>Book</span>
        <input aria-label="book" value={value.book} maxLength={200} disabled={disabled} placeholder={disabled ? undefined : 'The book this module is printed in'} onChange={(e) => commit({ book: e.target.value })} />
      </label>
    </div>
  )
}
