// 65f2k: changes that lost to someone else's on the same field, kept with their room until the GM
// picks one, so closing the room or reloading the page doesn't drop what they typed.
// Session storage: gone with the tab, and store.js clears it at sign-out.
const KEY = 'eb.both'
const NONE = []
let rooms = NONE // [{ key, cid, id, name, changes: [{ path, mine, saved }] }]
try {
  rooms = JSON.parse(sessionStorage.getItem(KEY)) || NONE
} catch {
  // blocked or unreadable: this page's memory still has them
}
const listeners = new Set()

export const bothChangedRooms = () => rooms
export const bothChanged = (key) => rooms.find((r) => r.key === key)?.changes || NONE
export function subscribeBoth(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
function set(next) {
  rooms = next
  try {
    sessionStorage.setItem(KEY, JSON.stringify(rooms))
  } catch {
    // as above
  }
  for (const fn of listeners) fn()
}
// Adds to a room's changes; a later one on the same field replaces it.
export function addBothChanged(room, changes) {
  if (!changes.length) return
  const at = (c) => c.path.join('\n')
  const old = bothChanged(room.key).filter((c) => !changes.some((n) => at(n) === at(c)))
  set([...rooms.filter((r) => r.key !== room.key), { ...room, changes: [...old, ...changes] }])
}
// change: the very object, so one that has replaced it stays. Without it, all of them.
export function dropBothChanged(key, change) {
  set(rooms.map((r) => (r.key === key ? { ...r, changes: change ? r.changes.filter((c) => c !== change) : NONE } : r)).filter((r) => r.changes.length))
}
// All of them, or one module's or run's (it's been deleted).
export const forgetBothChanged = (cid) => rooms.length && set(cid ? rooms.filter((r) => r.cid !== cid) : NONE)
