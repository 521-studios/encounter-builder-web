// Who Encounter Builder is open to (04mpl.6, 521-architect admin-app.md section 3). This decides
// only what the page shows: the API checks each token itself.
import { createAccess, isNotOpen } from '@521studios/access'
import { config } from './config.js'

export const APP = 'encounter-builder'
export const access = createAccess({ app: APP, authority: config.authority })

// Which apps this person can see, for links to them deep in a page. App sets it before it draws one.
let can = () => true
export const setCan = (fn) => (can = fn)
export const sees = (app) => can(app)

export const notOpen = (e) => isNotOpen(e?.status, e?.body)
// Which invite page an accept that failed means, or null when it isn't about being let in.
export const shutBy = (e) => ({ invite_refused: 'refused', invite_failed: 'failed' })[e?.body?.error] ?? null

// What's typed in the page's boxes, for someone whose changes are no longer saved.
export const typed = (doc = document) =>
  [...doc.querySelectorAll('.app textarea, .app input:not([type]), .app input[type=text]')]
    .filter((el) => !el.readOnly && el.value.trim())
    .map((el) => `${(el.getAttribute('aria-label') || el.labels?.[0]?.textContent || 'Text').trim()}: ${el.value}`)
    .join('\n')
