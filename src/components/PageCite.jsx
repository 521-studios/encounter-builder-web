import { useEffect, useRef, useState } from 'react'
import { moduleContext } from '../context.js'
import { store, modKey, moduleInput } from '../store/store.js'
import { useMergedSaves } from '../useMergedSaves.js'
import BothChanged from './BothChanged.jsx'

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
  const latest = useRef(null)
  const merged = useMergedSaves({ key: modKey(module.id), cid: module.id, id: module.id, name: module.name, view: 'campaign' }, {
    toInput: moduleInput,
    read: () => body(latest.current),
    write: (p) => show({ ...latest.current, ...('name' in p && { name: p.name }), ...('source' in p && { book: p.source?.name || '' }) }),
    save: () => edit(latest.current),
  })
  const [value, setValue] = useState(() => {
    const { name, source } = merged.begin(module) || module // reopened before its save landed
    return (latest.current = { name, book: source?.name || '' })
  })
  const show = (next) => setValue((latest.current = next))
  const nameRef = useRef(null)
  useEffect(() => {
    if (!fresh) return
    nameRef.current.focus()
    nameRef.current.select()
  }, [fresh])
  useEffect(() => () => store.module.flush(module.id), [module.id])

  const body = ({ name, book }) => ({
    name: name.trim() || merged.last('name') || module.name,
    source: book.trim() ? { ...module.source, name: book.trim() } : null,
  })
  const commit = (fields) => {
    show({ ...latest.current, ...fields })
    edit(latest.current)
  }
  const edit = (next) => {
    const input = body(next)
    store.module.edit(module.id, input, {
      from: merged.from(),
      onSaved: (m) => {
        merged.adopt(m)
        onChange(moduleContext(m))
        onSaved?.({ id: modKey(module.id) })
      },
      onError: (e) => onSaveError?.(`module “${input.name}”`, modKey(module.id), e),
    })
  }
  return (
    <div className="module-fields" ref={merged.root} onBlur={merged.leave}>
      <BothChanged changes={merged.changes} labels={{ name: 'Name', source: 'Book' }} onUseMine={merged.useMine} onKeepOther={merged.keepOther} />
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
