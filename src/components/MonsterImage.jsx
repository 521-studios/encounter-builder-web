import { useId, useRef, useState } from 'react'
import { MAP_IMAGE_TYPES } from '../api/mapUpload.js'

// evzz: the picture every creature of a row shows in combat. "Add image", or its
// thumbnail, opens a box to choose a file or paste a link; it saves by itself.
// fromFile and fromLink store the image and resolve to { key, url }.
// Without them the picture only shows (a released encounter, or signed out).
export default function MonsterImage({ image, name, fromFile, fromLink, onChange }) {
  const [open, setOpen] = useState(false)
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [broken, setBroken] = useState('') // the url that failed to load
  const toggle = useRef(null)
  const boxEl = useRef(null)
  const box = useId()
  const src = image?.url || (image?.key ? `/${image.key}` : '')
  const label = `Image for ${name}`
  const canEdit = Boolean(fromFile && fromLink)
  if (!canEdit && (!src || broken === src)) return null

  const thumb = src && broken !== src ? <img src={src} alt={label} onError={() => setBroken(src)} /> : null
  if (!canEdit) return <span className="monster-image-thumb">{thumb}</span>

  const close = () => {
    setOpen(false)
    setError('')
    toggle.current?.focus()
  }
  // On the button too: focus is still there when the box has just opened.
  const onEscape = (e) => {
    if (e.key !== 'Escape' || !open || busy) return
    e.stopPropagation()
    close()
  }
  const get = async (work) => {
    setBusy(true)
    setError('')
    try {
      onChange(await work())
      setLink('')
      // Focus follows only a GM who is still here, not one typing elsewhere by now.
      const at = document.activeElement
      if (!at || at === document.body || at === toggle.current || boxEl.current?.contains(at)) toggle.current?.focus()
      setOpen(false)
    } catch (e) {
      setError(e.message)
      setOpen(true) // closed meanwhile: the reason still has to show
    } finally {
      setBusy(false)
    }
  }
  const getLink = () => link.trim() && !busy && get(() => fromLink(link.trim()))

  return (
    <>
      <button ref={toggle} type="button" className={thumb ? 'monster-image-thumb' : 'link monster-image-add'} aria-expanded={open} aria-controls={open ? box : undefined} onKeyDown={onEscape} onClick={() => (open ? close() : setOpen(true))}>
        {thumb || (src ? 'Image didn’t load' : 'Add image')}
      </button>
      {open && (
        <div id={box} ref={boxEl} className="monster-image-box" role="group" aria-label={label} onKeyDown={onEscape}>
          {thumb && <img className="monster-image-large" src={src} alt="" />}
          <label className="monster-image-file">
            Choose a file
            <input
              type="file"
              accept={MAP_IMAGE_TYPES.join(',')}
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = '' // the same file can be picked again after an error
                if (file) get(() => fromFile(file))
              }}
            />
          </label>
          <div className="monster-image-link">
            <label>
              or paste a link
              <input
                type="url" data-report-hide
                value={link}
                disabled={busy}
                placeholder="https://"
                onChange={(e) => setLink(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), getLink())}
              />
            </label>
            <button type="button" disabled={busy || !link.trim()} onClick={getLink}>Get image</button>
          </div>
          {src && (
            <button
              type="button"
              className="link"
              disabled={busy}
              onClick={() => {
                onChange(undefined)
                close()
              }}
            >
              Remove image
            </button>
          )}
          <p role="status" className="muted">{busy ? 'Getting the image…' : ''}</p>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </>
  )
}
