import { createContext, useEffect, useState, useSyncExternalStore } from 'react'

// 6i52 part 2: from WIDE up, the stat block of the selected creature, hazard or
// affliction reads in a panel beside the encounter instead of expanding inline, so the
// list stays short and the right of a wide screen isn't empty. One at a time.
// Narrower, cards expand inline as before (no panel, context null).
export const WIDE = '(min-width: 1800px)'
export const ReadingPanel = createContext(null) // { node, open, setOpen } while the panel shows

function useMedia(query) {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query)
      m.addEventListener('change', cb)
      return () => m.removeEventListener('change', cb)
    },
    () => window.matchMedia(query).matches,
  )
}

// Wraps the encounter editor: children, plus the panel when the window is wide.
export function WithReadingPanel({ children }) {
  const wide = useMedia(WIDE)
  const [node, setNode] = useState(null)
  const [open, setOpen] = useState(null) // the open card's id
  useEffect(() => {
    if (!wide) setOpen(null)
  }, [wide])
  return (
    <ReadingPanel.Provider value={wide && node ? { node, open, setOpen } : null}>
      <div className={wide ? 'editor-reading' : 'editor-plain'}>
        {children}
        {wide && (
          <aside className="reading-panel" aria-label="Stat block" data-testid="reading-panel">
            <div className="reading-target" ref={setNode} />
            <p className="muted reading-empty">Pick a creature, hazard or affliction to read its stat block here.</p>
          </aside>
        )}
      </div>
    </ReadingPanel.Provider>
  )
}
