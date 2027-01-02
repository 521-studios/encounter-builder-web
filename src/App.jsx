import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { bothChangedRooms, dropBothChanged, forgetBothChanged, subscribeBoth } from './bothChanged.js'
import { clearSaveErrorOnSave } from './model.js'
import {
  getAccessToken,
  login,
  logout,
  completeLogin,
  trySilentLogin,
  loadUser,
  tookSignedOut,
  onUserChange,
  onRenewal,
  renewSignIn,
  impersonation,
  getImpersonation,
  stopImpersonation,
  userinfoEmail,
  refreshAccessToken,
} from './auth/oidc.js'
import { ClosedNotice, ClosedPage } from '@521studios/access'
import { access, APP, notOpen, setCan, typed } from './access.js'
import { onNotOpen } from './api/client.js'
import SavedWork from './components/SavedWork.jsx'
import { SIGNED_OUT_NOTE } from './auth/sso.js'
import { config } from './config.js'
import { setTokenProvider } from './api/token.js'
import { ReportButton } from '@521studios/report-a-problem'
import '@521studios/report-a-problem/style.css'
import { callReports } from './api/reports.js'
import { errorMessage } from './api/errors.js'
import { chapters as chaptersApi } from './api/chapters.js'
import { encounters as encountersApi } from './api/encounters.js'
import { emptyContentItem } from './model.js'
import { parseLocation, urlFor } from './router.js'
import { setAnon, isAnon, setReading, isReading } from './api/anon.js'
import AppMenu from './components/AppMenu.jsx'
import RunModuleButton from './components/RunModuleButton.jsx'
import ShareModule from './components/ShareModule.jsx'
import CopyModuleButton from './components/CopyModuleButton.jsx'
import JoinModule from './components/JoinModule.jsx'
import { takeJoinLink, joinToken, forgetJoin, askCopy, takeCopy } from './invites.js'
import { savedAll, resetStore, unsavedText } from './store/store.js'
import { LOCAL_CAMPAIGN } from './store/localStore.js'
import Licences from './components/Licences.jsx'
import ModuleList from './components/ModuleList.jsx'
import SignedOut from './components/SignedOut.jsx'
import { resolveContext, hasLicences, isGuest, isPlay, isReadOnly, runContext, refreshed } from './context.js'
import CampaignSwitcher from './components/CampaignSwitcher.jsx'
import ChapterTree from './components/ChapterTree.jsx'
import EncounterEditor from './components/EncounterEditor.jsx'
import CampaignDetail from './components/CampaignDetail.jsx'
import ChapterDetail from './components/ChapterDetail.jsx'

// Admins only, so nobody else downloads it. A failed download would otherwise blank the whole app.
const ProblemReports = lazy(() => import('./problemReports.js').catch((e) => {
  console.error('the problem reports page did not load', e)
  return { default: () => <p role="alert">This page didn't load. Check your connection, then reload.</p> }
}))

// byy2: signing out drops the session first, so an edit that won't save has to be asked about here.
async function signOut() {
  if (!(await savedAll())) {
    if (!window.confirm("Some changes haven't been saved. Sign out and lose them?")) return
    resetStore()
  }
  forgetBothChanged()
  forgetJoin() // the next person in this tab isn't who the link was for
  return logout()
}

// 34y24: what a redirect to renew the sign-in would lose: a box that's open, a field in use, or a change that won't save.
const FIELD = 'textarea, select, input:not([type=search], [type=checkbox], [type=radio])'
const inUse = () => Boolean(document.querySelector('dialog[open], dialog:popover-open') || document.activeElement?.matches(FIELD))
const unsavedWork = async () => inUse() || !(await savedAll()) || inUse()

// The API clients pull the bearer from the live OIDC session.
setTokenProvider(getAccessToken)

// 04mpl.6: what someone may want to copy once their changes are no longer saved: those, and what's in the boxes.
const unsavedWords = () => [unsavedText(), typed()].filter(Boolean).join('\n\n')

// auth-service's /account (public-api.md §3), reached from the email in the header;
// impersonation starts there. lets-roll, the prod issuer until its cut-over, has
// none: there the authority is also the lets-roll host.
const accountURL =
  config.authority && config.authority !== config.letsRollUrl
    ? `${config.authority}/account?${new URLSearchParams({ client_id: config.clientId, return_to: `${window.location.origin}/` })}`
    : null

// Remembers that the user is in the no-sign-in ("quick") builder, so a reload
// drops them back into it (their work lives in localStorage) instead of the
// sign-in screen.
const ANON_ACTIVE_KEY = 'eb:anon:active'

export default function App() {
  const [status, setStatus] = useState('loading') // loading | anon | authed | shut (signed in, but not in the app: 04mpl.6)
  const [error, setError] = useState(null)
  const [signedOutNote, setSignedOutNote] = useState(false)
  const [campaign, setCampaign] = useState(null)
  const [linkedGame, setLinkedGame] = useState('') // matg: ?campaign=<game> with several runs
  // What the main pane shows: an encounter editor, the campaign/chapter detail
  // pages, or nothing. { kind: 'empty' | 'encounter' | 'campaign' | 'chapter', … }
  const [view, setView] = useState({ kind: 'empty' })
  const [reloadKey, setReloadKey] = useState(0) // bump to refresh the sidebar tree
  // An autosave failure surfaces here at the app level so it isn't lost when its
  // editor's inline indicator is gone: a flush that failed AFTER its editor/detail
  // closed (EncounterEditor's flush-on-leave), an encounter autosave that failed
  // mid-flight then Closed (EncounterEditor's mounted catch), and a still-open
  // campaign/chapter save failure (routed from useAutosave's onError, alongside its
  // inline indicator). Shape is { what, id }: `what` names the record, `id` keys it.
  // Cleared on Dismiss OR when the SAME record (matching id) next saves — id-keying is
  // what lets same-record recovery auto-clear without a DIFFERENT record's save wiping
  // record X's still-unsaved warning (views are mutually exclusive).
  const [saveError, setSaveError] = useState(null)
  const both = useSyncExternalStore(subscribeBoth, bothChangedRooms) // 65f2k: rooms with a choice left to make
  const [renewing, setRenewing] = useState(false) // 34y24: the sign-in needs renewing, and there's unsaved work
  // drhj: the sticky head's height, so a page's own sticky header (the editor's, on a
  // phone where the page scrolls as one) pins under it, not behind it.
  const headRef = useRef(null)
  useEffect(() => {
    const el = headRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--app-head-h', `${el.getBoundingClientRect().height}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  // r0j20: a room, chapter or settings page opens at its top, and closing it goes back to
  // where the list was: on a phone they share the page's one scroll.
  const mainRef = useRef(null)
  const listAt = useRef({}) // { of: the module or run, y }
  const shown = useRef({ page: '' })
  const of = campaign?.id, page = view.kind === 'empty' ? '' : `${view.kind} ${view.enc?.id || view.chapter?.id || ''}`
  // Else, on Forward, the browser moves the list to where the room was before the room is here.
  useEffect(() => { window.history.scrollRestoration = 'manual' }, [])
  useLayoutEffect(() => {
    const was = shown.current
    shown.current = { of, page }
    if (status !== 'authed' || (was.page === page && (was.of === of || !was.of))) return
    if (!was.page) listAt.current = { of: was.of, y: window.scrollY }
    window.scrollTo(0, !page && listAt.current.of === of ? listAt.current.y : 0)
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [of, page, status])
  const [email, setEmail] = useState(null) // mine, for the account link
  const [imp, setImp] = useState(null) // { sub, email } while impersonating
  const [join, setJoin] = useState(null) // 65f2k: the token of a link to someone's module
  const leaveJoin = () => {
    forgetJoin()
    setJoin(null)
  }
  // r8kxw: copyId: the module "Make my own copy" was pressed on; signing in goes on with it.
  const signIn = (copyId) => {
    askCopy(copyId)
    return login(copyId && urlFor(`module:${copyId}`)).catch((e) => setError(e.message || String(e)))
  }
  // 04mpl.6: who this page is for and what they can see. Asked before the app is drawn and never while it is,
  // so their work is never swapped for the closed page.
  const [seen, setSeen] = useState(access.checking)
  const [invite, setInvite] = useState(null) // why the link can't let them in: bad | refused | failed
  const [closedNow, setClosedNow] = useState(false) // closed while they're in it
  const who = useRef(null) // the sub, kept after they sign out
  const starting = useRef(true)
  const gone = useRef(false) // signed out while starting: the load check was refused
  const letIn = useRef(false) // by a link just now, and no token says so yet
  const now = useRef(status)
  now.current = status
  const know = (s) => {
    setCan(s.can)
    setSeen(s)
  }
  useEffect(() => onNotOpen(() => setClosedNow(true)), [])
  const copyNext = useRef(null)
  // Dropped once they leave the module. Not by status: signing in says 'authed' before the module is here.
  useEffect(() => campaign ? () => { copyNext.current = null } : undefined, [campaign])
  const booted = useRef(false)
  const backToEmpty = () => setView({ kind: 'empty' })
  const onSaved = (saved) => {
    setReloadKey((k) => k + 1)
    // Same-record recovery: clear the banner only when THIS record's save succeeds
    // (id-keyed), so a different record saving can't re-mask X's unsaved warning.
    setSaveError((prev) => clearSaveErrorOnSave(prev, saved))
  }
  const onSaveError = (what, id, e) => notOpen(e) || setSaveError({ what, id, status: e?.status }) // ClosedNotice says that one
  // 65f2k: the page with a choice left to make: a room's, a chapter's, or the module's settings.
  const isShown = (r) => (r.view === 'campaign' ? view.kind === 'campaign' : r.id === (r.view === 'chapter' ? view.chapter : view.enc)?.id)
  const openBoth = async (r) => {
    if (r.view === 'campaign') return setView({ kind: 'campaign' })
    if (r.view !== 'chapter') return setView({ kind: 'encounter', enc: { id: r.id } })
    try {
      const chapter = (await chaptersApi.list(r.cid)).find((c) => c.id === r.id)
      if (chapter) setView({ kind: 'chapter', chapter, tab: 'config' })
      else dropBothChanged(r.key) // someone deleted it: there's nothing left to choose
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  // Any successful save of a record clears its stale error banner (id-keyed) — including
  // edits that don't change sidebar-visible state, so EncounterEditor's signature-gated
  // onSaved never fires (a description fix recovering from a failed autosave). Chapter/
  // campaign saves clear through onSaved directly (they fire it on every save).
  const onSaveOk = (id) => setSaveError((prev) => clearSaveErrorOnSave(prev, { id }))

  // Restore the campaign + main view from the query string (deep-link, reload, and
  // back/forward). The context (module or run) is fetched by its id; a chapter view
  // needs its full record (ChapterDetail reads name/party/order), so we fetch the
  // campaign's chapters and match by id. An encounter view needs only the id. A
  // failure that can't resolve the campaign at all (stale/unknown campaign, or a
  // failed fetch) degrades to the campaign list; a failure to resolve a chapter
  // within a loaded campaign keeps the campaign and shows its empty pane. Stable
  // (only setters + module imports), so effects can depend on it.
  const restores = useRef(0)
  const restoreFromSearch = useCallback(async (search) => {
    const mine = ++restores.current // Back again while this one waits: only the last may set the page (woq45)
    const toCampaignList = () => {
      copyNext.current = null
      if (isReading()) window.history.replaceState({}, '', '/') // else Back onto an address that needs a sign-in would be sent here for ever
      setCampaign(isAnon() ? LOCAL_CAMPAIGN : null) // aruo3: the list needs a sign-in
      setView({ kind: 'empty' })
    }
    const { campaignId, view: target } = parseLocation(search)
    setLinkedGame('')
    if (target.kind === 'reports' && !isAnon() && !isReading()) {
      setCampaign(null)
      return setView(target)
    }
    if (!campaignId) return toCampaignList()
    try {
      // oxgu.2: a module, a run, or lets-roll's ?campaign=<game> link (that game's run).
      const c = await resolveContext(campaignId)
      if (mine !== restores.current) return
      // A game linked to several runs lands on the list, which asks which one.
      if (!c && campaignId.startsWith('game:')) setLinkedGame(campaignId.slice(5))
      if (!c) return toCampaignList()

      // Resolve the view (including any awaited fetch) BEFORE committing state, so
      // campaign + view land in a single render. If setCampaign committed before an
      // awaited chapter fetch, the URL-sync effect could fire on the intermediate
      // campaign-only state and clobber the more-specific chapter URL on back/forward.
      let nextView
      if (target.kind === 'encounter') {
        nextView = { kind: 'encounter', enc: { id: target.encounterId } }
      } else if (target.kind === 'chapter') {
        try {
          const all = await chaptersApi.list(c.id)
          const ch = all.find((x) => String(x.id) === target.chapterId)
          nextView = ch ? { kind: 'chapter', chapter: ch, tab: target.tab } : { kind: 'empty' }
        } catch (e) {
          // A chapter-fetch failure degrades to the loaded campaign's empty pane —
          // not all the way back to the campaign list, which would drop the campaign.
          console.error('Encounter Builder: could not load the deep-linked chapter:', e)
          nextView = { kind: 'empty' }
        }
      } else if (target.kind === 'campaign' || (target.kind === 'licences' && c.kind === 'module')) {
        nextView = { kind: target.kind }
      } else {
        nextView = { kind: 'empty' }
      }
      if (mine !== restores.current) return
      setCampaign(c)
      setView(nextView)
    } catch (e) {
      if (mine !== restores.current) return
      // Stale link / context fetch failed: degrade to the campaign list (which surfaces
      // its own load error), logging so the failure isn't silent.
      console.error('Encounter Builder: could not restore navigation from the URL:', e)
      toCampaignList()
    }
  }, [])

  // Enter the no-sign-in builder: flip the anon flag (API clients now delegate to
  // the localStore), remember it for reload, and land in the single synthetic
  // campaign's flat encounter list — or, on reload with a deep link, restore that
  // view. Reuses the 'authed' shell; isAnon() distinguishes anon-only chrome.
  const enterAnon = useCallback(async (rehydrate) => {
    setStatus('loading') // from an example the shell is up already, and would list the rooms before the first is made
    setReading(false)
    setAnon(true)
    try { localStorage.setItem(ANON_ACTIVE_KEY, '1') } catch { /* storage unavailable — non-fatal */ }
    const { campaignId, view: linked } = parseLocation(window.location.search)
    // Restore a deep link to a specific item; a bare ?campaign= lands like a fresh entry.
    if (rehydrate && campaignId && linked.kind !== 'empty') {
      await restoreFromSearch(window.location.search)
    } else {
      setCampaign(LOCAL_CAMPAIGN) // skip the campaign picker — quick tool has one
      // fgzf: the quick tool lands IN an encounter (the last one, or a new one with
      // the creature search open), not on an empty shell.
      const encs = await encountersApi.list(LOCAL_CAMPAIGN.id).catch(() => [])
      const enc = encs.at(-1) ||
        (await encountersApi
          .create(LOCAL_CAMPAIGN.id, { name: 'Untitled encounter', currency: {}, content: [emptyContentItem('monster')] })
          .catch(() => null))
      setView(enc ? { kind: 'encounter', enc } : { kind: 'empty' })
    }
    setStatus('authed')
  }, [restoreFromSearch])

  // Leave anon mode back to the sign-in screen. Work stays in localStorage, so
  // re-entering restores it; we only clear the auto-re-enter flag.
  //
  // Deliberately do NOT flip the runtime isAnon() flag here: unmounting the open
  // editor runs its flush-on-leave autosave during teardown (and useAutosave's
  // microtask flush), which must still route a pending sub-debounce edit to the
  // localStore — flipping the flag first would send it to /api/app with no bearer
  // (401, silent loss). The flag is a page-session property: it resets naturally on
  // the next full load (the "Sign in" redirect, or a manual reload), and the
  // sign-in screen issues no app-API calls, so leaving it set until then is inert.
  const exitAnon = () => {
    try { localStorage.removeItem(ANON_ACTIVE_KEY) } catch { /* non-fatal */ }
    setCampaign(null)
    setView({ kind: 'empty' })
    setStatus('anon')
    window.history.replaceState({}, '', '/') // signing in returns to the address, and ?campaign=local isn't theirs
  }

  // Who's here, whether Encounter Builder is open to them, and then the page their address asks for. Again after Try
  // again, a sign-in in another tab, or an invite that let them in.
  const start = useCallback(async ({ callbackFailed = false, copyId = null } = {}) => {
    starting.current = true
    gone.current = false
    setStatus('loading')
    know(access.checking)
    setInvite(null)
    setClosedNow(false)
    try {
      const { user, stored } = await loadUser() // jgtn: an expired user is refreshed first
      who.current = user?.profile.sub || who.current
      if (user && accountURL) userinfoEmail(user.access_token).then(setEmail, () => {})
      const s = user ? await getImpersonation().catch((e) => setError(`Impersonation failed: ${e.message || e}`)) : null
      if (s) {
        setImp({ sub: s.sub, email: null })
        userinfoEmail(s.token).then((e) => setImp((i) => i && { ...i, email: e }), () => {})
      }
      const ask = async () => {
        if (!user) return access.check()
        if (impersonation.active()) return s ? access.check({ token: s.token }) : { ...access.checking, state: 'unknown' } // never our own in its place
        return access.check({ token: letIn.current ? await refreshAccessToken() : user.access_token, refresh: refreshAccessToken })
      }
      let can = await ask().catch((e) => (console.warn('could not renew the sign-in', e), { ...access.checking, state: 'unknown' }))
      if (can.state === 'open') letIn.current = false
      if (!user && stored && can.state === 'closed') can = { ...can, state: 'unknown' } // someone is signed in, and can't be asked about now
      if (user) know(can)
      const open = can.state === 'open'
      if (!user) {
        if (tookSignedOut()) setSignedOutNote(true)
        // Auto-re-enter the quick builder if that's where the user was; else the
        // sign-in screen (which also offers the no-sign-in path).
        let wasAnon = false
        try { wasAnon = localStorage.getItem(ANON_ACTIVE_KEY) === '1' } catch { /* non-fatal */ }
        const { campaignId, view: linked } = parseLocation(window.location.search)
        const needsSignIn = joinToken() || linked.kind === 'reports' || (campaignId && campaignId !== LOCAL_CAMPAIGN.id) // bsdti: keep the link for after it
        if (open && wasAnon && !needsSignIn) {
          know(can)
          await enterAnon(true)
        } else if (callbackFailed || stored || !(await trySilentLogin().catch((e) => (console.warn('silent sign-in failed', e), false)))) { // signed in elsewhere? (once per tab)
          know(can) // not before: it may be open to who that finds
          // r8kxw: an example's address opens to read. Any other keeps its link for after signing in.
          const example = open && !joinToken() && campaignId?.startsWith('module:') && (await resolveContext(campaignId).catch(() => null))
          if (example) {
            setReading(true)
            await restoreFromSearch(window.location.search)
          }
          setStatus(example ? 'authed' : 'anon')
        }
      } else if (!open) {
        if (!gone.current) setStatus('shut')
      } else {
        // Restore the deep-linked view before revealing the app, so a reload lands back
        // on the same encounter/chapter instead of flashing the campaign list.
        copyNext.current = copyId
        await restoreFromSearch(window.location.search)
        if (!gone.current) setStatus('authed')
      }
    } catch (e) {
      setError(`Couldn't start: ${e.message || e}`)
      setSeen((was) => (was.state === 'checking' ? { ...was, state: 'unknown' } : was))
      setStatus('anon')
    }
    starting.current = false
    if (gone.current) leftSignedOut()
  }, [restoreFromSearch, enterAnon])
  const leftSignedOut = () => {
    setStatus('anon')
    now.current = 'anon' // the list may answer before the page is drawn again
    know(access.checking)
    access.check().then((s) => now.current === 'anon' && know(s))
  }

  useEffect(() => {
    if (booted.current) return // once, even under StrictMode (the auth code is single-use)
    booted.current = true
    takeJoinLink() // first: nothing may keep an address with the token in it
    setJoin(joinToken())
    const copyId = takeCopy()
    ;(async () => {
      let callbackFailed = false
      if (window.location.pathname === '/auth/callback') {
        let back = '/'
        try {
          back = await completeLogin()
        } catch (e) {
          callbackFailed = true // show this, don't redirect away from it
          setError(`Sign-in failed: ${e.message || e}`)
        }
        window.history.replaceState({}, '', back) // drop code/state from the URL
      }
      // Back from /account with an impersonation ticket: keep it, drop it from the URL.
      const rest = impersonation.take(window.location.hash)
      if (rest !== null) window.history.replaceState({}, '', window.location.pathname + window.location.search + rest)
      if (impersonation.takeEnded()) setError('The impersonation session has ended.')
      await start({ callbackFailed, copyId })
    })()
    onRenewal(unsavedWork, setRenewing)
    return onUserChange((u) => {
      if (starting.current) return (gone.current = !u)
      if (isReading()) return u && window.location.reload() // signed in after all, perhaps in another tab; there's nothing unsaved
      if (!u) return leftSignedOut()
      if (who.current && u.profile.sub !== who.current) return window.location.reload() // someone else signed in, in another tab: nothing here is theirs
      if (now.current === 'authed') return
      if (isAnon()) return window.location.reload() // they left the quick builder
      if (now.current !== 'shut') return start()
      // Their token was renewed, as it is each time they come back to the tab: only news if they're let in now.
      access.check({ token: u.access_token }).then((s) => s.state === 'open' && now.current === 'shut' && start())
    })
  }, [start])

  // Reflect the current nav state in the URL so reload/back/forward and shareable
  // deep-links work. Guarded on a real change so restore (which sets state to match
  // the URL) doesn't push a redundant entry — and so back/forward, which change the
  // URL first, don't get a spurious push when restore re-syncs the state.
  useEffect(() => {
    if (status !== 'authed') return
    // matg: while the list asks which run, keep ?campaign=<game> so a reload asks again.
    const target = urlFor(campaign?.id || (linkedGame && `game:${linkedGame}`), view)
    if (target !== window.location.pathname + window.location.search) {
      // aruo3: without a sign-in only the local campaign has a page. An entry for any other address would send Back
      // there, and from there straight here again.
      const stray = isAnon() && parseLocation(window.location.search).campaignId !== LOCAL_CAMPAIGN.id
      window.history[stray ? 'replaceState' : 'pushState']({}, '', target)
    }
  }, [campaign, view, status, linkedGame])

  // Back/forward: re-derive the view from the (already-updated) URL.
  useEffect(() => {
    if (status !== 'authed') return
    const onPop = () => restoreFromSearch(window.location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [status, restoreFromSearch])

  // A link opened in a tab that's already here changes only the fragment.
  useEffect(() => {
    const onHash = () => {
      if (!takeJoinLink()) return
      if (isAnon() || isReading()) window.location.reload() // it needs a sign-in
      else setJoin(joinToken())
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  const reading = status === 'authed' && isReading()
  const joining = (status === 'authed' || status === 'shut') && Boolean(join) && !invite && !isAnon() && !reading
  // 04mpl.6: the closed page, or one of an invite's, in place of the app. What it says is the package's.
  const shut = (status === 'loading' && seen.state !== 'open') || (status === 'anon' && (Boolean(join) || seen.state !== 'open')) || (status === 'shut' && !joining)
  const signedIn = !reading && !isAnon() && (status === 'authed' || status === 'shut')

  const impName = imp && (imp.email || `user ${imp.sub}`)
  return (
    <>
    <div className="app" role={shut ? undefined : 'main'}>
      {/* drhj: the band and title bar stay put when the page scrolls (TEAM.md). */}
      <div className="app-head" ref={headRef}>
        {imp && (
          <div className="impersonating" role="status" data-testid="impersonation-banner">
            <span>
              Viewing as <strong data-report-hide>{impName}</strong> (impersonating).
            </span>
            <button onClick={() => savedAll().then(stopImpersonation)}>Stop</button>
          </div>
        )}
        {renewing && (
          <div className="save-error-banner renew" role="alert">
            Your sign-in has run out, so changes may not save. Renewing it reloads the page: copy anything you haven't saved first.{' '}
            <button type="button" onClick={() => renewSignIn().catch((e) => setError(e.message || String(e)))}>Renew sign-in</button>
          </div>
        )}
        <header className="topbar">
          <AppMenu accountURL={accountURL} can={seen.can} />
          {status === 'authed' && isAnon() ? (
            <button className="link" onClick={exitAnon}>Exit</button>
          ) : reading ? (
            campaign && (
              <span className="who">
                <button className="link" onClick={() => signIn()}>Sign in</button>
              </span>
            )
          ) : signedIn ? (
            <span className="who">
              {accountURL && email ? (
                <span className="account" data-report-hide title={imp ? `${email} (as ${impName})` : email}>
                  <a href={accountURL}>{email}</a>
                  {imp ? <span className="as"> (as {impName})</span> : null}
                </span>
              ) : null}
              {config.reports && status === 'authed' && (
                <ReportButton app="encounter-builder" version={config.build} call={callReports} adminHref="/?view=reports"
                  context={{ game_id: campaign?.letsRollGameId || undefined, encounter_id: view.enc?.id }} />
              )}
              <button className="link" onClick={() => signOut().catch((e) => setError(e.message || String(e)))}>Sign out</button>
            </span>
          ) : null}
        </header>
        {closedNow && status === 'authed' && <ClosedNotice app={APP} unsaved={unsavedWords} />}
        {(joining || (status === 'authed' && !reading && !campaign)) && (
          <div className="titlebar">
            <h2 className="titlebar-name">{joining ? 'A module shared with you' : view.kind === 'reports' ? 'Problem reports' : 'Your modules and runs'}</h2>
            {view.kind === 'reports' && !joining && (
              <div className="titlebar-actions">
                <button onClick={backToEmpty}>Your modules and runs</button>
              </div>
            )}
          </div>
        )}
        {status === 'authed' && !joining && campaign && (
          <CampaignSwitcher
            campaign={campaign}
            anon={isAnon() || reading}
            onOpen={(c) => {
              setCampaign(c)
              backToEmpty()
            }}
            onAll={() => {
              setCampaign(null)
              backToEmpty()
            }}
            onSettings={() => setView({ kind: 'campaign' })}
            actions={
              campaign.kind === 'module' && (isGuest(campaign) ? (<>
                {reading && <button onClick={() => (setCampaign(null), backToEmpty())}>Examples</button>}
                <CopyModuleButton
                  key={campaign.id}
                  primary
                  moduleId={campaign.moduleId}
                  name={campaign.name}
                  auto={() => {
                    const now = copyNext.current === campaign.moduleId
                    copyNext.current = null // once: coming back here later makes no copy
                    return now
                  }}
                  onCopy={reading ? signIn : undefined}
                  onOpen={(mine) => {
                    setCampaign(mine)
                    backToEmpty()
                  }}
                />
              </>) : (
                <>
                  <ShareModule key={campaign.id} module={campaign} />
                  <RunModuleButton
                    module={campaign}
                    onStarted={(run) => {
                      setCampaign(run)
                      backToEmpty()
                    }}
                  />
                </>
              ))
            }
          />
        )}
      </div>

      {status === 'authed' && both.filter((r) => r.cid === campaign?.id && !isShown(r)).map((r) => (
        <div key={r.key} className="save-error-banner both-changed-banner" role="status">
          “{r.name || (r.view ? 'Untitled chapter' : 'Untitled encounter')}” was also changed somewhere else. That version is saved; yours is kept until you choose.{' '}
          <button type="button" className="link" onClick={() => openBoth(r)}>Open it</button>
        </div>
      ))}
      {saveError && (
        <div className="save-error-banner" role="alert" data-testid="save-error-banner">
          {[403, 404].includes(saveError.status)
            ? `Your last change to ${saveError.what} wasn’t saved: ${saveError.status === 403 ? 'you can’t change this module any more' : 'it was deleted, or you can’t open this module any more'}. If your text is still on the page, copy it.`
            : `A background save failed — your last change to ${saveError.what} may not have been saved. Re-open it and check.`}{' '}
          <button type="button" className="link" onClick={() => setSaveError(null)}>Dismiss</button>
        </div>
      )}

      {shut && (
        <ClosedPage
          seen={seen}
          email={imp ? imp.email : email}
          invite={status === 'anon' && join ? 'signed-out' : status === 'shut' ? invite : null}
          line={signedOutNote && status === 'anon' ? SIGNED_OUT_NOTE : null}
          onSignIn={() => signIn()}
          onSignUp={accountURL ? () => window.location.assign(`${config.authority}/signup`) : undefined}
          onSwitch={imp ? undefined : () => login(undefined, { switching: true }).catch((e) => setError(e.message || String(e)))}
          onRetry={() => (invite ? setInvite(null) : start())}
        >
          {seen.state === 'closed' && <SavedWork />}
        </ClosedPage>
      )}
      {status === 'loading' && !shut && <p>Loading…</p>}
      {((status === 'anon' && !shut) || (reading && !campaign)) && (
        <SignedOut
          back={reading}
          note={signedOutNote}
          onSignIn={() => signIn()}
          onQuick={() => enterAnon(false)}
          onCopy={signIn}
          onOpen={(c) => {
            setAnon(false)
            setReading(true)
            setCampaign(c)
            backToEmpty()
            setStatus('authed')
          }}
        />
      )}
      {joining && (
        <JoinModule
          key={join}
          token={join}
          closed={seen.state === 'closed'}
          onShut={(why) => {
            if (!why || why === 'bad') leaveJoin() // it would come back with every reload
            setInvite(why)
            setStatus('shut')
          }}
          onCancel={leaveJoin}
          onOpen={(c) => {
            leaveJoin()
            if (status === 'shut') { // let in just now, which only a new token says
              letIn.current = true
              window.history.replaceState({}, '', urlFor(c.id, { kind: 'empty' }))
              return start()
            }
            setCampaign(c)
            backToEmpty()
          }}
        />
      )}
      {status === 'authed' && !joining && view.kind === 'reports' && (
        <div className="problem-reports">
          <Suspense fallback={<p>Loading…</p>}>
            <ProblemReports call={callReports} reportId={view.reportId} onOpen={(reportId) => setView({ kind: 'reports', reportId })} />
          </Suspense>
        </div>
      )}
      {status === 'authed' && !reading && !joining && !campaign && view.kind !== 'reports' && (
        <ModuleList
          gameId={linkedGame}
          onOpen={(c, { fresh } = {}) => {
            setLinkedGame('')
            setCampaign(c)
            if (fresh) setView({ kind: 'campaign', fresh })
            else backToEmpty()
          }}
        />
      )}

      {status === 'authed' && !joining && campaign && (
        <div className="two-pane">
          <aside className="sidebar">
            <ChapterTree
              campaignId={campaign.id}
              play={isPlay(campaign)}
              readOnly={isReadOnly(campaign)}
              reloadKey={reloadKey}
              onEdit={(enc) => setView({ kind: 'encounter', enc })}
              onEditChapter={(chapter) => setView({ kind: 'chapter', chapter })}
              selectedId={view.kind === 'encounter' ? view.enc.id : null}
              openChapterId={view.kind === 'chapter' ? view.chapter.id : null}
            />
          </aside>
          <section className="main" ref={mainRef}>
            {view.kind === 'encounter' && (
              <EncounterEditor
                // Remount per encounter so autosave refs (dirty/saving/enc) are
                // isolated: switching mid-save must not reset the outgoing
                // encounter's dirty flag and drop its last edit.
                key={view.enc.id}
                campaignId={campaign.id}
                context={campaign}
                encounterId={view.enc.id}
                focusName={Boolean(view.enc.fresh)}
                onClose={() => {
                  backToEmpty()
                  setReloadKey((k) => k + 1)
                }}
                onSaved={onSaved}
                onSaveError={onSaveError}
                onSaveOk={onSaveOk}
                onDeleted={() => {
                  backToEmpty()
                  setReloadKey((k) => k + 1)
                }}
                onOpenEncounter={(id) => setView({ kind: 'encounter', enc: { id } })}
                onOpenChapter={(chapter) => setView({ kind: 'chapter', chapter, tab: 'map' })}
              />
            )}
            {view.kind === 'licences' && hasLicences(campaign) && <Licences key={campaign.id} module={campaign} onClose={() => setView({ kind: 'campaign' })} />}
            {/* A licences address of a module that has been closed since shows its settings. */}
            {(view.kind === 'campaign' || (view.kind === 'licences' && !hasLicences(campaign))) && (
              <CampaignDetail
                key={campaign.id}
                campaign={campaign}
                onLicences={() => setView({ kind: 'licences' })}
                onOpenCopy={(c) => setCampaign(c)}
                onOpenEncounter={(id) => setView({ kind: 'encounter', enc: { id } })}
                onCampaignChange={(c) => setCampaign(refreshed(c))}
                fresh={view.fresh}
                onClose={backToEmpty}
                onSaved={onSaved}
                onSaveError={onSaveError}
                onDeleted={() => {
                  setCampaign(null) // back to the module list, which re-fetches: the deleted one is gone
                  backToEmpty()
                }}
                onOpenRun={(r) => {
                  setCampaign(runContext(r, campaign.name, campaign.source)) // b9wd: a run blocking its module's delete
                  setView({ kind: 'campaign' })
                }}
              />
            )}
            {view.kind === 'chapter' && (
              <ChapterDetail
                key={view.chapter.id}
                campaignId={campaign.id}
                readOnly={isReadOnly(campaign)}
                chapter={view.chapter}
                initialTab={view.tab || 'config'}
                onTabChange={(tab) => setView((v) => ({ ...v, tab }))}
                onClose={() => {
                  backToEmpty()
                  setReloadKey((k) => k + 1)
                }}
                onSaved={onSaved}
                onSaveError={onSaveError}
                onDeleted={() => {
                  backToEmpty()
                  setReloadKey((k) => k + 1)
                }}
                onOpenEncounter={(id) => setView({ kind: 'encounter', enc: { id } })}
              />
            )}
            {view.kind === 'empty' && (
              <div className="empty-main" data-testid="empty-main">
                <span className="muted">{isReadOnly(campaign) ? 'Select an encounter to read it.' : 'Select an encounter, or create one in the sidebar.'}</span>
                {hasLicences(campaign) && <p><button type="button" className="link" onClick={() => setView({ kind: 'licences' })}>Licences and credits</button></p>}
              </div>
            )}
          </section>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    </>
  )
}
