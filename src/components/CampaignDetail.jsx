import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { settings as settingsApi } from '../api/settings.js'
import { chapters as chaptersApi } from '../api/chapters.js'
import { encounters as encountersApi } from '../api/encounters.js'
import { ClueRollup } from './Clues.jsx'
import { errorMessage, notSaved, saysWhy } from '../api/errors.js'
import { store, noteLost, flushState, subscribeFlush, setKey, modKey, saveFailed, settingsInput, MERGED_LABEL, SAVE_LABEL, resetStore } from '../store/store.js'
import { PARTY_DEFAULT, resolveParty } from '../party.js'
import { treasureTotalForLevel } from '../pf2eRules.js'
import { useChapterSummary } from '../useRollup.js'
import PartyFields from './PartyFields.jsx'
import TreasureRollup from './TreasureRollup.jsx'
import { xpText } from '../budget.js'
import RunLink from './RunLink.jsx'
import { ModuleFields } from './PageCite.jsx'
import { RunVariantAll, setAllVariants } from './Variants.jsx'
import { api } from '../api/client.js'
import { hasLicences, isGuest, isReadOnly } from '../context.js'
import OpenModule from './OpenModule.jsx'
import { fork } from '../revs.js'
import { useMergedSaves } from '../useMergedSaves.js'
import BothChanged from './BothChanged.jsx'
import Facts from './Facts.jsx'
import Story, { useStory } from './Story.jsx'
import { isAnon } from '../api/anon.js'
import { uploadModuleImage } from '../api/mapUpload.js'
import { partyText } from './Reading.jsx'
import { rowsFromInput } from '../model.js'
import { forgetBothChanged } from '../bothChanged.js'

// Campaign detail: the base of the expected-party inheritance chain. Set the
// campaign-wide default party level + PC count (persisted on change, no Save
// button); chapters and encounters inherit these unless they override. Empty
// fields fall back to the app default.
// b9wd: what Delete removes, said before the GM confirms.
const DELETE_CONFIRM = {
  run: (c) =>
    `Delete the run "${c.name}"? Its play state (kills, progress, release records) goes for good. ` +
    `Treasure already released stays with the party, combat already sent stays in Let’s Roll, and the module ${c.moduleName ? `"${c.moduleName}" ` : ''}is kept.`,
  module: (c) => `Delete the module "${c.name}" with all its chapters and encounters? If you’ve shared it, the people you invited lose it too, but copies they’ve made stay. This can't be undone.`,
}

export default function CampaignDetail({ campaign, onCampaignChange, onClose, onSaved, onSaveError, onDeleted, onOpenRun, onLicences, onOpenCopy, onOpenEncounter, fresh = false }) {
  const [value, setValue] = useState(null) // { party_level, party_size, edition, content } | null while loading
  const readOnly = isReadOnly(campaign)
  const guest = isGuest(campaign) // its name and book, opening it and deleting it are the owner's
  const [allChapters, setAllChapters] = useState([]) // for per-encounter inheritance in the rollup
  const [allEncounters, setAllEncounters] = useState([]) // every encounter (campaign-wide rollup)
  const [error, setError] = useState(null)
  const [rollupError, setRollupError] = useState(false) // chapters/encounters list failed — rollup can't be trusted
  const [reloadKey, setReloadKey] = useState(0) // bump to re-fetch the rollup's lists on retry
  const [deleteError, setDeleteError] = useState(null)
  const [blockingRuns, setBlockingRuns] = useState(null) // a module's runs, which must go before it can

  // Autosave via the store's flush layer (rtd8b-2). Settings carry no per-record
  // id, so onSaved stamps campaign.id explicitly — that's the id onSaveError keys
  // the banner on, so App's same-record clear can match. 3kni.
  const saveState = useSyncExternalStore(subscribeFlush, () => {
    const states = [setKey(campaign.id), modKey(campaign.id)].map(flushState)
    return ['error', 'saving', 'unsaved', 'unstored'].find((s) => states.includes(s)) || 'saved'
  })
  const latest = useRef(null) // value, for what answers later
  const show = (next) => setValue((latest.current = next))
  const merged = useMergedSaves({ key: setKey(campaign.id), cid: campaign.id, id: campaign.id, name: campaign.name, view: 'campaign' }, {
    toInput: settingsInput,
    read: () => settingsInput(latest.current),
    write: (p) => show({
      ...latest.current, ...Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v ?? null])),
      ...(p.content && { content: rowsFromInput(latest.current.content, p.content) }),
    }),
    save: () => edit(latest.current),
  })
  useEffect(() => () => settingsApi.flush(campaign.id), [campaign.id])
  const here = useRef(false) // these settings are on the page
  useEffect(() => {
    here.current = true
    return () => void (here.current = false)
  }, [])

  // Campaign summary rolled up BY CHAPTER (one row per chapter, XP/treasure/target
  // summed). Called unconditionally before the early return (rules of hooks).
  const summary = useChapterSummary(allChapters, allEncounters, (enc) =>
    resolveParty({
      encounter: enc,
      chapter: allChapters.find((c) => c.id === enc.chapter_id) || null,
      campaign: value,
    }),
  )

  useEffect(() => {
    let alive = true
    setValue(null)
    setError(null)
    setRollupError(false)
    settingsApi
      .get(campaign.id)
      .then((rec) => {
        if (!alive) return
        const s = merged.begin(rec) || rec // opened again before its save landed
        show({ party_level: s.party_level ?? null, party_size: s.party_size ?? null, edition: s.edition ?? null, content: s.content || [] })
      })
      .catch((e) => alive && setError(errorMessage(e)))
    // The rollup needs both lists: chapters drive per-encounter party inheritance,
    // encounters are the loot. If either fails, flag it so the rollup shows an
    // error instead of a plausible-but-wrong (or empty) total.
    chaptersApi.list(campaign.id).then((cs) => alive && setAllChapters(cs)).catch(() => alive && setRollupError(true))
    encountersApi.list(campaign.id).then((es) => alive && setAllEncounters(es.map(fork))).catch(() => alive && setRollupError(true))
    return () => {
      alive = false
    }
  }, [campaign.id, reloadKey])

  const changeStory = useStory(setKey(campaign.id), (fn) => commit({ ...latest.current, content: fn(latest.current.content) }), value !== null)
  function commit(next) {
    show(next)
    edit(next)
  }
  function edit(next) {
    // PUT replaces the settings, so every write carries the edition too (fe1z).
    settingsApi.edit(campaign.id, settingsInput(next), {
      from: merged.from(),
      onSaved: (s) => {
        setError(null)
        merged.adopt(s)
        onSaved && onSaved({ ...s, id: campaign.id })
      },
      onError: (e) => {
        setError(notSaved(e))
        if (!saysWhy(e) || !here.current) onSaveError?.('campaign settings', campaign.id, e) // as in a chapter
      },
    })
  }

  // gql1.4.1: each changed encounter saves through the editor's own write path.
  const [variantNote, setVariantNote] = useState(null)
  function playAllAs(name) {
    const changes = setAllVariants(allEncounters, name)
    const n = changes.length
    const enc = (k) => `${k} ${k === 1 ? 'encounter' : 'encounters'}`
    if (!n) return setVariantNote({ text: `${name}: every encounter already plays it.` })
    // Design (#215): the note reports what saved, not what was asked for.
    let ok = 0
    let failed = 0
    let done = false
    const settle = () => {
      if (done || ok + failed < n) return
      done = true
      setVariantNote(failed
        ? { text: `${name}: ${ok} of ${enc(n)} saved; ${failed} failed to save.`, error: true }
        : { text: `${name}: ${enc(n)} changed.` })
    }
    setVariantNote({ text: `${name}: saving ${enc(n)}…`, saving: true })
    for (const [e, variant] of changes) {
      encountersApi.edit(campaign.id, e.id, { ...e, variant }, {
        onSaved: (saved) => { ok++; noteLost(campaign.id, saved); settle(); onSaved && onSaved(saved) },
        onError: (err) => {
          failed++
          settle()
          onSaveError && onSaveError(`encounter “${e.name || 'Untitled encounter'}”`, e.id, err)
        },
      })
      encountersApi.flush(campaign.id, e.id)
    }
    setAllEncounters((es) => es.map((e) => ({ ...e, variant: changes.find(([c]) => c.id === e.id)?.[1] ?? e.variant })))
  }

  // A module's runs, fresh: a module with runs can't be deleted (no cascade).
  const runsOfModule = async () => ((await api.runs()) || []).filter((r) => r.module_id === campaign.moduleId)

  // 65f2k: a guest ends their own access.
  async function leave() {
    if (!window.confirm(`Leave "${campaign.name}"? It goes from your list, and you’d need a new link to come back. Copies you’ve made stay.`)) return
    setDeleteError(null)
    try {
      await settingsApi.flush(campaign.id) // afterwards it would be refused
      await api.leaveModule(campaign.moduleId)
      resetStore(campaign.id) // drop what couldn't be saved, or every later try is refused too
      onSaved?.({ id: campaign.id }) // and its save-failed banner
      forgetBothChanged(campaign.id)
      onDeleted && onDeleted()
    } catch (e) {
      setDeleteError(errorMessage(e))
    }
  }

  async function del() {
    setDeleteError(null)
    setBlockingRuns(null)
    try {
      if (campaign.kind === 'module') {
        // Ask before the confirm, so the GM never confirms a delete bound to fail.
        const runs = await runsOfModule()
        if (runs.length) return setBlockingRuns(runs)
      }
      if (!window.confirm(DELETE_CONFIRM[campaign.kind](campaign))) return
      if (campaign.kind === 'run') await api.deleteRun(campaign.runId)
      else {
        // Save pending edits first: after the delete they'd 404, and if it's refused they're kept.
        await Promise.all([settingsApi.flush(campaign.id), store.module.flush(campaign.id)])
        await api.deleteModule(campaign.moduleId)
        settingsApi.cancel(campaign.id) // drop one that failed, or leaving retries it
        store.module.cancel(campaign.id)
        for (const id of [campaign.id, modKey(campaign.id)]) onSaved?.({ id }) // and its save-failed banner
      }
      forgetBothChanged(campaign.id)
      onDeleted && onDeleted()
    } catch (e) {
      // A run started between the check and the delete: name it too.
      const runs = e?.status === 409 && campaign.kind === 'module' ? await runsOfModule().catch(() => []) : []
      if (runs.length) setBlockingRuns(runs)
      else setDeleteError(errorMessage(e))
    }
  }

  if (error && !value) return <p className="error" role="alert">{error}</p>
  if (!value) return <p>Loading…</p>

  // Campaign is the base layer; an empty field falls back to the app default.
  const inherited = { level: PARTY_DEFAULT.level, size: PARTY_DEFAULT.size, levelSource: 'default', sizeSource: 'default' }
  // Reference: a full level's treasure at the campaign's base party level/size.
  const base = resolveParty({ campaign: value })
  const referenceCp = treasureTotalForLevel(base.level, base.size) * 100

  // Design (#215): the header never says "Saved" beside a failed "play every encounter as".
  const headState = variantNote?.error ? 'error' : variantNote?.saving ? 'saving' : saveState

  const story = (
    <Story of={setKey(campaign.id)} place="module" content={value.content} readOnly={readOnly} rooms={allEncounters} onOpenEncounter={onOpenEncounter}
      upload={isAnon() ? undefined : (file) => uploadModuleImage(campaign.id, file)}
      change={changeStory} />
  )
  return (
    <section className="detail campaign-detail" data-testid="campaign-detail">
      <div className="detail-header">
        <div className="detail-head">
          <h2>{campaign.name}</h2>
          {!readOnly && <span className={`save-state${saveFailed(headState) ? ' save-state--error' : ' muted'}`} data-testid="settings-saved">{headState === 'saved' && merged.combined ? MERGED_LABEL : SAVE_LABEL[headState]}</span>}
          <button type="button" className="link" onClick={onClose}>Close</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      {campaign.kind === 'module' && !guest && <ModuleFields key={campaign.id} module={campaign} onChange={onCampaignChange} onSaved={onSaved} onSaveError={onSaveError} fresh={fresh} />}
      {guest && !readOnly && <Facts rows={[['Book', campaign.source?.name]]} />}
      {guest && !readOnly && <p className="muted">Only {campaign.ownerName || 'its owner'} can change its name and book.</p>}
      {readOnly && story}
      {hasLicences(campaign) && <p><button type="button" className="link" onClick={onLicences}>Licences and credits</button></p>}
      {readOnly ? <Facts rows={[['Book', campaign.source?.name], ['Expected party', partyText(base)], ['Edition', value.edition === 'legacy' ? 'Legacy' : 'Remastered']]} /> : (
        <p className="muted">
          {campaign.kind === 'run' && (
            <span data-testid="run-of">A run of {campaign.moduleName || 'a module'}. Content edits here change the module. </span>
          )}
          Defaults for the expected party level and number of PCs. Chapters and
          encounters inherit these unless they set their own.
        </p>
      )}
      {!readOnly && (
        <div ref={merged.root} onBlur={merged.leave}>
        <BothChanged changes={merged.changes} enc={value} rooms={allEncounters} onUseMine={merged.useMine} onKeepOther={merged.keepOther} />
        <PartyFields
          value={value}
          inherited={inherited}
          onChange={commit}
        />
        {/* fe1z: a legacy book's creatures cite Bestiary pages, not Monster Core's. */}
        <label className="field edition-field">
          <span>Edition</span>
          <select aria-label="edition" value={value.edition || ''} onChange={(e) => commit({ ...value, edition: e.target.value || null })}>
            <option value="">Remastered</option>
            <option value="legacy">Legacy</option>
          </select>
          <span className="muted">Search lists this edition’s creatures, hazards, afflictions and items first, and picks them.</span>
        </label>
        {story}
        </div>
      )}

      {campaign.kind === 'run' && <RunLink run={campaign} onChange={onCampaignChange} />}

      {campaign.kind === 'run' && <RunVariantAll encounters={allEncounters} onSet={playAllAs} />}
      {variantNote && (
        <p className={variantNote.error ? 'error' : 'muted'} role="status" data-testid="variant-all-note">{variantNote.text}</p>
      )}
      {campaign.kind === 'run' && <ClueRollup encounters={allEncounters} />}
      <TreasureRollup
        rollup={summary}
        title="Summary"
        rowLabel="Chapter"
        secondaryLabel="XP"
        secondaryOf={(r) => xpText(r.xp, r.unrated)}
        referenceCp={referenceCp}
        emptyLabel="No encounters yet."
        loadError={rollupError}
        onReload={() => setReloadKey((k) => k + 1)}
      />
      {campaign.kind === 'module' && !guest && <OpenModule module={campaign} onChange={onCampaignChange} onOpenCopy={onOpenCopy} />}
      {guest && campaign.via !== 'open' && (
        <p className="delete-zone">
          <button type="button" className="link danger" onClick={leave}>Leave this module</button>
        </p>
      )}
      {DELETE_CONFIRM[campaign.kind] && !guest && (
        // ilm8: Delete lives at the bottom, away from Close.
        <p className="delete-zone">
          <button type="button" className="link danger" aria-label={`Delete ${campaign.kind} ${campaign.name}`} onClick={del}>
            Delete {campaign.kind}
          </button>
        </p>
      )}
      {deleteError && <p className="error" role="alert" data-testid="delete-error">{deleteError}</p>}
      {blockingRuns && (
        <p className="error" role="alert" data-testid="delete-blocked">
          Runs still use this module:{' '}
          {blockingRuns.map((r, i) => (
            <span key={r.id}>
              {i > 0 && ', '}
              <button type="button" className="link" onClick={() => onOpenRun && onOpenRun(r)}>{r.name || 'Untitled run'}</button>
            </span>
          ))}
          . Delete them first, then the module.
        </p>
      )}
    </section>
  )
}
