// Query-string routing for the SPA. We encode navigation in the query string
// (`/?campaign=…&encounter=…`) rather than the path so the CloudFront edge always
// serves index.html at `/` — no SPA path-rewrite/fallback needed at the edge (this
// app must not own edge config; see CLAUDE.md). Three pure, unit-testable helpers:
// parseLocation reads the current location into {campaignId, view}; locationFor
// builds the bare query string for a nav state; urlFor wraps it into the path+query
// the App pushes to the History API.

const CHAPTER_URL_TABS = ['summary', 'map'] // config is the default, never in the URL

// parseLocation(search) → { campaignId, view } where view is one of:
//   { kind: 'empty' } | { kind: 'campaign' } | { kind: 'licences' } (r8kxw)
//   | { kind: 'encounter', encounterId } | { kind: 'chapter', chapterId[, tab] }
//   | { kind: 'reports'[, reportId] }, the admins' problem reports (tpp4w.3), in no campaign
// A chapter's non-default tab (summary/map) rides along as &tab= (irmr), so reload
// and back/forward keep it; config is the default and stays out of the URL.
// `search` is a location.search string (with or without the leading '?').
// oxgu.2: the context id is a module (`?module=` → 'module:<id>') or a run
// (`?run=` → 'run:<id>'). lets-roll still deep-links `?campaign=<game_id>`, which
// parses to 'game:<id>' for the App to resolve to the run linked to that game; the
// no-sign-in builder's one campaign stays `?campaign=local`.
const KEY_PARAMS = [['module', 'module:'], ['run', 'run:']]
function contextKey(p) {
  for (const [param, prefix] of KEY_PARAMS) if (p.get(param)) return prefix + p.get(param)
  const c = p.get('campaign')
  if (!c) return null
  return c === 'local' ? 'local' : `game:${c}`
}

export function parseLocation(search) {
  const p = new URLSearchParams(search || '')
  const campaignId = contextKey(p)
  if (!campaignId && p.get('view') === 'reports') return { campaignId, view: { kind: 'reports', reportId: p.get('report') || undefined } }
  if (!campaignId) return { campaignId: null, view: { kind: 'empty' } }

  const encounterId = p.get('encounter')
  if (encounterId) return { campaignId, view: { kind: 'encounter', encounterId } }

  const chapterId = p.get('chapter')
  if (chapterId) {
    const tab = p.get('tab')
    return { campaignId, view: CHAPTER_URL_TABS.includes(tab) ? { kind: 'chapter', chapterId, tab } : { kind: 'chapter', chapterId } }
  }

  if (p.get('view') === 'licences') return { campaignId, view: { kind: 'licences' } }
  if (p.get('view') === 'settings') return { campaignId, view: { kind: 'campaign' } }

  return { campaignId, view: { kind: 'empty' } }
}

// locationFor(campaignId, view) → the query string (no leading '?') for that nav
// state, or '' for the root (campaign list). `view` is the App's view object:
//   { kind: 'empty' | 'campaign' | 'encounter'(enc.id) | 'chapter'(chapter.id) | 'reports'(reportId) }
export function locationFor(campaignId, view = { kind: 'empty' }) {
  if (view.kind === 'reports') return new URLSearchParams({ view: 'reports', ...(view.reportId && { report: view.reportId }) }).toString()
  if (!campaignId) return ''
  const [param, prefix] = KEY_PARAMS.find(([, pre]) => campaignId.startsWith(pre)) || ['campaign', campaignId.startsWith('game:') ? 'game:' : '']
  const p = new URLSearchParams({ [param]: campaignId.slice(prefix.length) })
  if (view.kind === 'encounter' && view.enc?.id) p.set('encounter', view.enc.id)
  else if (view.kind === 'chapter' && view.chapter?.id) {
    p.set('chapter', view.chapter.id)
    if (CHAPTER_URL_TABS.includes(view.tab)) p.set('tab', view.tab)
  }
  else if (view.kind === 'campaign') p.set('view', 'settings')
  else if (view.kind === 'licences') p.set('view', 'licences')
  return p.toString()
}

// urlFor(campaignId, view) → the full path+query to push ('/' or '/?…').
export function urlFor(campaignId, view) {
  const q = locationFor(campaignId, view)
  return q ? `/?${q}` : '/'
}
