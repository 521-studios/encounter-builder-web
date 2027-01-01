// 65f2k: a link that lets someone in to a module, `/#join=<token>`, as Party Treasure's is.
// A fragment never reaches a server or its logs, and the API takes the token only in bodies.
const JOIN = 'join'
const KEY = 'eb.join' // kept for this tab, as signing in drops the fragment

export const inviteURL = (origin, token) => `${origin}/#${new URLSearchParams({ [JOIN]: token })}`

// Keeps a link's token for this tab and drops it from the address. True if there was one.
export function takeJoinLink(win = window) {
  const p = new URLSearchParams(win.location.hash.replace(/^#/, ''))
  const token = p.get(JOIN)
  if (!token) return false
  p.delete(JOIN)
  const rest = p.toString()
  win.sessionStorage.setItem(KEY, token)
  win.history.replaceState({}, '', win.location.pathname + win.location.search + (rest && `#${rest}`))
  return true
}

// r8kxw: "Make my own copy" pressed while signed out: the module to copy after signing in. Any other
// sign-in clears it, and the page takes it once, so it can't make a copy nobody asked for.
const COPY = 'eb.copy'
export function askCopy(moduleId, win = window) {
  if (moduleId) win.sessionStorage.setItem(COPY, moduleId)
  else win.sessionStorage.removeItem(COPY)
}
export function takeCopy(win = window) {
  const id = win.sessionStorage.getItem(COPY)
  win.sessionStorage.removeItem(COPY)
  return id
}

export const joinToken = (win = window) => win.sessionStorage.getItem(KEY)
export const forgetJoin = (win = window) => win.sessionStorage.removeItem(KEY)
