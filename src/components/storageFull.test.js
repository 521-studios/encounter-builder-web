import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import ChapterDetail from './ChapterDetail.jsx'
import CampaignDetail from './CampaignDetail.jsx'
import { holdUnsaved, resetStore, store } from '../store/store.js'
import { LOCAL_CAMPAIGN, localStore, resetLocalStore } from '../store/localStore.js'
import { setAnon } from '../api/anon.js'

const realFetch = globalThis.fetch
const NOT_STORED = /^Not saved: this browser’s storage is full or blocked$/
afterEach(() => {
  cleanup()
  resetStore()
  resetLocalStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

// o4y9: the label said Saved. Work still goes on in memory, so nothing is blocked.
test('with no sign-in and storage full, every save label says so, until a save works again', async (t) => {
  const fill = () => t.mock.method(Object.getPrototypeOf(localStorage), 'setItem', () => { throw new Error('QuotaExceededError') }).mock
  setAnon(true)
  globalThis.fetch = async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ results: [] }), text: async () => '{"results":[]}' })
  const cid = LOCAL_CAMPAIGN.id
  const enc = localStore.encounters.create({ name: 'Cave', content: [] })
  const chapter = localStore.chapters.create({ name: 'One' })

  const editor = render(<EncounterEditor campaignId={cid} encounterId={enc.id} />)
  const title = await screen.findByDisplayValue('Cave')
  const label = () => screen.getByTestId('save-state')
  const rename = async (value) => {
    fireEvent.change(title, { target: { value } })
    await act(async () => store.encounters.flush(cid, enc.id))
  }
  await rename('Den')
  assert.equal(label().textContent, 'Saved')
  const full = fill()
  await rename('Lair')
  assert.match(label().textContent, NOT_STORED)
  assert.match(label().className, /save-state--error/)
  assert.equal(title.value, 'Lair')
  let end
  act(() => { end = holdUnsaved() })
  assert.equal(label().textContent, 'Unsaved changes…', 'Monster Lab is still working')
  act(() => end())
  assert.match(label().textContent, NOT_STORED)
  full.restore()
  act(() => localStore.chapters.update(chapter.id, { name: 'One' })) // a sidebar edit, saved at once
  assert.equal(label().textContent, 'Saved')
  const again = fill()
  act(() => localStore.chapters.update(chapter.id, { name: 'One' }))
  assert.match(label().textContent, NOT_STORED)
  again.restore()
  await rename('Nest')
  assert.equal(label().textContent, 'Saved')
  editor.unmount()

  fill()
  localStore.settings.put({})
  render(<ChapterDetail campaignId={cid} chapter={chapter} chapters={[chapter]} encounters={[]} />)
  assert.match((await screen.findByTestId('chapter-saved')).textContent, NOT_STORED)
  assert.match(screen.getByTestId('chapter-saved').className, /save-state--error/)
  cleanup()
  render(<CampaignDetail campaign={LOCAL_CAMPAIGN} />)
  await waitFor(() => assert.match(screen.getByTestId('settings-saved').textContent, NOT_STORED))
  assert.match(screen.getByTestId('settings-saved').className, /save-state--error/)
  act(() => store.settings.edit(cid, { party_level: 3 }))
  assert.equal(screen.getByTestId('settings-saved').textContent, 'Unsaved…')
  cleanup()

  setAnon(false) // signed in, the server has it
  render(<ChapterDetail campaignId="c1" chapter={chapter} chapters={[chapter]} encounters={[]} />)
  const saved = await screen.findByTestId('chapter-saved')
  assert.equal(saved.textContent, 'Saved')
  assert.doesNotMatch(saved.className, /save-state--error/)
  t.mock.method(console, 'error', () => {})
  globalThis.fetch = async () => { throw new Error('offline') }
  store.chapters.edit('c1', chapter.id, { name: 'Two' })
  await act(async () => store.chapters.flush('c1', chapter.id))
  assert.equal(saved.textContent, 'Save failed')
  assert.match(saved.className, /save-state--error/)
})
