import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { settings as settingsApi } from '../api/settings.js'
import { chapters as chaptersApi } from '../api/chapters.js'
import { encounters as encountersApi } from '../api/encounters.js'
import { errorMessage, notSaved, saysWhy } from '../api/errors.js'
import { flushState, subscribeFlush, chKey, chapterInput, saveFailed, MERGED_LABEL, SAVE_LABEL, dirtyEdit } from '../store/store.js'
import { resolveParty } from '../party.js'
import { carry } from '../revs.js'
import { same } from '../mergeLate.js'
import { useMergedSaves } from '../useMergedSaves.js'
import { dropBothChanged } from '../bothChanged.js'
import BothChanged from './BothChanged.jsx'
import Facts from './Facts.jsx'
import { partyText } from './Reading.jsx'
import ThreatShort from './ThreatShort.jsx'
import { isCombatRoom, hasThreat, roomTypeLabel, rowsFromInput } from '../model.js'
import { naturalSort } from '../sort.js'
import { useRollup } from '../useRollup.js'
import PartyFields from './PartyFields.jsx'
import TreasureRollup from './TreasureRollup.jsx'
import ChapterMap from './ChapterMap.jsx'
import { isAnon } from '../api/anon.js'
import { uploadMapImage } from '../api/mapUpload.js'
import MapImageUpload from './MapImageUpload.jsx'
import PageCite from './PageCite.jsx'
import Story, { useStory } from './Story.jsx'

// The chapter detail's three tabs: About (party override, its own text), Summary (treasure/XP
// rollup), Map (connectivity graph). The title bar + name/error stay above the tabs.
const CHAPTER_TABS = [
  { id: 'config', label: 'About' },
  { id: 'summary', label: 'Summary' },
  { id: 'map', label: 'Map' },
]

// The last opened page of each chapter, by chKey: an upload from a closed one goes through it.
const newest = new Map()

// Chapter detail: the chapter's name + expected-party override, and rename/delete.
// Edits persist on change (no Save button); party fields inherit from campaign
// settings when left empty. Every save sends the whole chapter, its map too (chapterInput),
// so that one missing what someone else saved meanwhile can be told from a change. The body is
// tabbed (About / Summary / Map); the rollup hook runs unconditionally so its tab
// shows fresh numbers regardless of which tab is active.
export default function ChapterDetail({ campaignId, chapter, onClose, onSaved, onDeleted, onSaveError, onOpenEncounter, initialTab = 'config', onTabChange, readOnly = false }) {
  // irmr: App keeps the tab in its view (and so the URL). Follow it when it changes
  // (back/forward between tabs of the same chapter) and report clicks up.
  const [tab, setTab] = useState(initialTab)
  useEffect(() => setTab(initialTab), [initialTab])
  // The chapter as the page has it. `latest` is the same for what answers later: an upload
  // takes seconds, and the map saves as it closes, so their render's value may be old by then.
  // The `chapter` prop isn't refreshed after a save.
  const latest = useRef(null)
  const show = (next) => setValue((latest.current = next))
  const body = () => chapterInput({ ...latest.current, name: latest.current.name.trim() || merged.last('name') || chapter.name })
  const merged = useMergedSaves({ key: chKey(campaignId, chapter.id), cid: campaignId, id: chapter.id, name: chapter.name, view: 'chapter' }, {
    toInput: chapterInput,
    read: body,
    write: (p) => show({
      ...latest.current, ...p,
      ...('party_level' in p && { party_level: p.party_level ?? null }),
      ...('party_size' in p && { party_size: p.party_size ?? null }),
      ...(p.content && { content: rowsFromInput(latest.current.content, p.content) }),
      ...(p.map_image && { map_image: { ...p.map_image, url: `/${p.map_image.key}` } }), // as uploadMapImage answers
    }),
    save: () => edit(),
    settles: ({ path: [field, id], mine, saved }) => (field !== 'map_positions' ? null : same(mine, given.current[id]) ? 'theirs' : same(saved, given.current[id]) ? 'mine' : null),
  })
  const [value, setValue] = useState(() => {
    const was = merged.begin(chapter) // opened again before its save landed
    const c = { ...chapter, ...(was && { party_level: null, party_size: null, ...was }) }
    return (latest.current = {
      name: c.name || '',
      order: c.order,
      party_level: c.party_level ?? null,
      party_size: c.party_size ?? null,
      source: c.source || null,
      content: c.content || [],
      map_positions: c.map_positions,
      map_image: c.map_image && { url: `/${c.map_image.key}`, ...c.map_image },
    })
  })
  const [campaignSettings, setCampaignSettings] = useState(null) // null while loading
  const [settingsError, setSettingsError] = useState(false) // campaign settings load failed
  const [chapterEncounters, setChapterEncounters] = useState([]) // this chapter's encounters (for the rollup)
  const [rooms, setRooms] = useState([]) // every room of the module, for [[links]]
  const [encountersError, setEncountersError] = useState(false) // encounters list failed to load (rollup is unreliable)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0) // bump to re-fetch the encounters list on retry

  // Autosave now runs through the store's flush layer (rtd8b-2): the indicator
  // reads flush state; commit() mirrors the built input into the store, which
  // debounces the PUT. Flush a pending edit when leaving.
  const saveState = useSyncExternalStore(subscribeFlush, () => flushState(chKey(campaignId, chapter.id)))
  useEffect(() => () => chaptersApi.flush(campaignId, chapter.id), [campaignId, chapter.id])
  const here = useRef(false) // this chapter is on the page
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])

  // Always-visible chapter treasure rollup (per encounter). Called unconditionally
  // before the early return (rules of hooks); tolerates the still-loading state.
  // Resolve each encounter's party from the LIVE edited party fields, not the stale
  // `chapter` prop — otherwise changing this chapter's PC count/level doesn't
  // recompute the rollup until you leave and re-open (the prop reloads then).
  const liveChapter = { ...chapter, party_level: value.party_level, party_size: value.party_size }
  const rollup = useRollup(chapterEncounters, (enc) => resolveParty({ encounter: enc, chapter: liveChapter, campaign: campaignSettings }))

  useEffect(() => {
    let alive = true
    setEncountersError(false)
    setSettingsError(false) // a retry (reloadKey) re-fetches settings too — clear the stale banner
    settingsApi
      .get(campaignId)
      .then((s) => alive && setCampaignSettings(s))
      .catch(() => {
        // The chapter's own override is still editable; flag that the inherited
        // campaign values couldn't load so the shown defaults aren't a silent lie.
        if (!alive) return
        setCampaignSettings({})
        setSettingsError(true)
      })
    encountersApi
      .list(campaignId)
      // Natural-sort (A1, A2, A3, A7, A10, A15, A23 — not lexical, not list order)
      // so the rollup + map match the sidebar's ordering, not the API's.
      .then((all) => {
        if (!alive) return
        setRooms(all)
        setChapterEncounters(naturalSort(all.filter((e) => e.chapter_id === chapter.id), (e) => e.name || ''))
      })
      .catch(() => {
        // Don't let a load failure masquerade as an empty chapter in the rollup —
        // flag it so TreasureRollup shows an error + retry instead of "no encounters".
        if (alive) setEncountersError(true)
      })
    return () => {
      alive = false
    }
  }, [campaignId, chapter.id, reloadKey])

  // Persist on change — but never PUT an empty name (the API requires one); the
  // field then shows a "name is required" hint until it's filled back in.
  function commit(next) {
    const was = latest.current.name
    show(next)
    if (next.name.trim() || next.name === was || dirtyEdit(chKey(campaignId, chapter.id))) edit() // or the last letter left would be saved
  }
  function edit(what = '') {
    const input = body()
    if (!input.name) return
    chaptersApi.edit(campaignId, chapter.id, input, {
      from: merged.from(),
      onSaved: (updated) => {
        setError(null)
        merged.adopt(updated)
        onSaved && onSaved(updated)
      },
      onError: (e) => {
        setError(notSaved(e))
        if (!saysWhy(e) || !here.current) onSaveError?.(`chapter “${input.name}”${what}`, chapter.id, e) // as in a room
      },
    })
  }

  // Persist the map: the GM's hand-arranged layout and/or the image's rotate/scale.
  function saveMap(patch) {
    show({ ...latest.current, ...patch })
    edit(' map')
  }
  const changeStory = useStory(chKey(campaignId, chapter.id), (fn) => commit({ ...latest.current, content: fn(latest.current.content) }))
  const saveMapRef = useRef(saveMap)
  saveMapRef.current = saveMap
  useEffect(() => void newest.set(chKey(campaignId, chapter.id), saveMapRef), [campaignId, chapter.id])
  // The map saves every room's place. Only what was moved since it was drawn is a change; a room
  // with no place saved yet keeps the one it was given, unless either of us has moved it.
  const given = useRef({})
  function saveLayout(now, drawn) {
    const saved = latest.current.map_positions ?? {}
    const moved = carry({ map_positions: drawn }, { map_positions: now }, { map_positions: saved }).map_positions
    const unmoved = Object.fromEntries(Object.entries(now).filter(([id, at]) => !(id in moved) && !Array.isArray(at))) // an array is a passage's bends
    for (const id of Object.keys(drawn)) if (!(id in saved)) given.current[id] = drawn[id] // the same on everyone's page
    saveMap({ map_positions: { ...unmoved, ...moved } })
  }

  async function del() {
    if (!window.confirm(`Delete chapter "${value.name.trim() || 'Untitled chapter'}"? Its encounters move to Unsorted.`)) return
    try {
      await chaptersApi.flush(campaignId, chapter.id) // kept if the delete is refused
      await chaptersApi.remove(campaignId, chapter.id)
      chaptersApi.cancel(campaignId, chapter.id) // drop one that failed, or every tab hide retries it
      dropBothChanged(chKey(campaignId, chapter.id))
      onDeleted && onDeleted()
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  if (campaignSettings === null) return <p>Loading…</p>

  // An empty chapter field inherits from campaign settings (then app default).
  const inherited = resolveParty({ campaign: campaignSettings })
  const nameMissing = value.name.trim() === ''

  const story = (
    <Story of={chKey(campaignId, chapter.id)} place="chapter" content={value.content} readOnly={readOnly} rooms={rooms} onOpenEncounter={onOpenEncounter}
      upload={isAnon() ? undefined : (file) => uploadMapImage(campaignId, chapter.id, file)}
      change={changeStory} />
  )
  return (
    <section className="detail chapter-detail" data-testid="chapter-detail" ref={merged.root} onBlur={merged.leave}>
      {/* Title + tabs pin together as one sticky header; only the active panel scrolls
          under them, and its width is isolated so a wide map can't push the header. */}
      <div className="detail-header">
        <div className="detail-head">
          {readOnly ? <h2 className="title-input read-title">{value.name || 'Untitled chapter'}</h2> : (
            <input
              className="title-input"
              aria-label="chapter name"
              value={value.name}
              autoFocus
              onChange={(e) => commit({ ...value, name: e.target.value })}
            />
          )}
          <PageCite source={value.source} label="chapter" disabled={readOnly} onChange={(source) => commit({ ...value, source })} />
          {!readOnly && <span className={`save-state${saveFailed(saveState) ? ' save-state--error' : ' muted'}`} data-testid="chapter-saved">{saveState === 'saved' && merged.combined ? MERGED_LABEL : SAVE_LABEL[saveState]}</span>}
          <button type="button" className="link" onClick={onClose}>Close</button>
        </div>
        {nameMissing && !readOnly && <p className="error" role="alert">Name is required.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <BothChanged changes={merged.changes} enc={value} rooms={rooms} labels={{ name: 'Chapter name', source: 'Page', map_image: 'Map picture' }} onUseMine={merged.useMine} onKeepOther={merged.keepOther} />

        <div className="tabs" role="tablist" aria-label="Chapter sections">
          {CHAPTER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`chtab-${t.id}`}
              aria-controls={`chpanel-${t.id}`}
              aria-selected={tab === t.id}
              className={`tab${tab === t.id ? ' tab--active' : ''}`}
              onClick={() => {
                setTab(t.id)
                onTabChange?.(t.id)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tab-panel">
      {tab === 'config' && (
        <div role="tabpanel" id="chpanel-config" aria-labelledby="chtab-config">
          {readOnly ? (
            <>
              {story}
              {settingsError && <p className="error" role="alert">Couldn’t load the module’s party, so the one shown may be wrong.</p>}
              <Facts rows={[['Expected party', partyText(resolveParty({ chapter: value, campaign: campaignSettings }))]]} />
            </>
          ) : (
            <>
              <p className="muted">
                Expected party for this chapter. Its encounters inherit these unless they set their
                own; leave a field empty to inherit from the module.
              </p>
              <PartyFields
                value={value}
                inherited={inherited}
                inheritedError={settingsError}
                onChange={(next) => commit({ ...value, ...next })}
              />
              {story}
            </>
          )}
          {/* ilm8: Delete lives at the bottom of About, away from Close. */}
          {!readOnly && (
            <p className="delete-zone">
              <button type="button" className="link danger" aria-label={`Delete chapter ${value.name.trim() || 'Untitled chapter'}`} onClick={del}>Delete chapter</button>
            </p>
          )}
        </div>
      )}

      {tab === 'summary' && (
        <div role="tabpanel" id="chpanel-summary" aria-labelledby="chtab-summary">
          <TreasureRollup
            rollup={rollup}
            title="Chapter treasure"
            rowLabel="Encounter"
            secondaryLabel="Type / difficulty"
            // egmm: an untyped (Combat) room with nothing to fight is "—", not a fight.
            secondaryOf={(r) => {
              const type = isCombatRoom(r.roomType) ? '' : roomTypeLabel(r.roomType)
              if (!hasThreat(r.roomType) || !r.challenges) return type || '—'
              return <>{type && `${type} · `}<ThreatShort band={rollup.loading ? { threat: r.threat } : r} /></>
            }}
            emptyLabel="No encounters in this chapter yet."
            loadError={encountersError}
            onReload={() => setReloadKey((k) => k + 1)}
          />
        </div>
      )}

      {tab === 'map' && (
        <div role="tabpanel" id="chpanel-map" aria-labelledby="chtab-map">
          {/* Uploads need the API; the no-account (anon) builder has no bucket. */}
          {!isAnon() && !readOnly && (
            <MapImageUpload upload={(file) => uploadMapImage(campaignId, chapter.id, file)} mapImage={value.map_image} onChange={(map_image) => newest.get(chKey(campaignId, chapter.id)).current({ map_image })} />
          )}
          <ChapterMap
            encounters={chapterEncounters}
            onOpenEncounter={onOpenEncounter}
            positions={value.map_positions}
            onPositionsChange={readOnly ? undefined : saveLayout}
            mapImage={value.map_image}
            onMapImageChange={readOnly ? undefined : (map_image) => saveMap({ map_image })}
          />
        </div>
      )}
      </div>
    </section>
  )
}
