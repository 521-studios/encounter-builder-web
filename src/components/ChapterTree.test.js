import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import ChapterTree from './ChapterTree.jsx'
import { resetStore } from '../store/store.js'
import { setAnon } from '../api/anon.js'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})
const res = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) })
const chapters = [
  { id: 'ch1', name: 'One', order: 0 },
  { id: 'ch2', name: 'Two', order: 1 },
]
const encs = [
  { id: 'e1', name: 'A1', status: 'prepared', chapter_id: 'ch1' },
  { id: 'e2', name: 'B1', status: 'prepared', chapter_id: 'ch2' },
  { id: 'e3', name: 'Loose', status: 'prepared', chapter_id: '' },
]

// 7cks: a long campaign opens with only the open encounter's chapter (and Unsorted)
// expanded; selecting an encounter elsewhere expands its chapter.
test('ChapterTree: only the current chapter and Unsorted start expanded', async () => {
  setAnon(false)
  globalThis.fetch = async (url) => res(String(url).endsWith('/chapters') ? chapters : encs)
  const props = { campaignId: 'c1', onEdit: () => {}, onEditChapter: () => {}, reloadKey: 0 }
  const { rerender } = render(<ChapterTree {...props} selectedId="e2" />)
  await screen.findByRole('button', { name: /^B1/ })
  assert.equal(screen.queryByRole('button', { name: /^A1/ }), null) // ch1 collapsed
  assert.ok(screen.getByRole('button', { name: /^Loose/ })) // Unsorted open

  rerender(<ChapterTree {...props} selectedId="e1" />)
  await screen.findByRole('button', { name: /^A1/ }) // selecting expands its chapter

  fireEvent.click(screen.getByRole('button', { name: 'Collapse One' }))
  assert.equal(screen.queryByRole('button', { name: /^A1/ }), null) // and the GM can still collapse it
})

test('ChapterTree: an open chapter counts as current; moving the open room expands its new chapter', async () => {
  setAnon(false)
  let list = encs
  globalThis.fetch = async (url) => res(String(url).endsWith('/chapters') ? chapters : list)
  const props = { campaignId: 'c1', onEdit: () => {}, onEditChapter: () => {} }
  const { rerender } = render(<ChapterTree {...props} reloadKey={0} openChapterId="ch1" />)
  await screen.findByRole('button', { name: /^A1/ }) // viewing ch1 → expanded
  assert.equal(screen.queryByRole('button', { name: /^B1/ }), null)

  // Open A1, then move it into the collapsed ch2 (a save bumps reloadKey).
  rerender(<ChapterTree {...props} reloadKey={0} selectedId="e1" />)
  list = encs.map((e) => (e.id === 'e1' ? { ...e, chapter_id: 'ch2' } : e))
  rerender(<ChapterTree {...props} reloadKey={1} selectedId="e1" />)
  await screen.findByRole('button', { name: /^B1/ }) // ch2 expanded with the moved room
  assert.ok(screen.getByRole('button', { name: /^A1/ }))
})

test('ChapterTree: a lone chapter starts expanded even with nothing open', async () => {
  setAnon(false)
  globalThis.fetch = async (url) => res(String(url).endsWith('/chapters') ? [chapters[0]] : [encs[0]])
  render(<ChapterTree campaignId="c1" onEdit={() => {}} onEditChapter={() => {}} reloadKey={0} />)
  await screen.findByRole('button', { name: /^A1/ })
})

test('ChapterTree: moving the open room into a collapsed Unsorted expands Unsorted', async () => {
  setAnon(false)
  let list = encs
  globalThis.fetch = async (url) => res(String(url).endsWith('/chapters') ? chapters : list)
  const props = { campaignId: 'c1', onEdit: () => {}, onEditChapter: () => {}, selectedId: 'e1' }
  const { rerender } = render(<ChapterTree {...props} reloadKey={0} />)
  await screen.findByRole('button', { name: /^A1/ })
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Unsorted' }))
  assert.equal(screen.queryByRole('button', { name: /^Loose/ }), null)
  list = encs.map((e) => (e.id === 'e1' ? { ...e, chapter_id: '' } : e))
  rerender(<ChapterTree {...props} reloadKey={1} />)
  await screen.findByRole('button', { name: /^Loose/ }) // Unsorted re-expanded…
  assert.ok(screen.getByRole('button', { name: /^A1/ })) // …showing the moved room
})

// 0vby: Prepared is the default and shows no tag; any other status keeps its tag.
test('ChapterTree: a row shows its status only when it is not Prepared', async () => {
  setAnon(false)
  const mixed = [
    { id: 'e3', name: 'Loose', status: 'prepared', chapter_id: '' },
    { id: 'e4', name: 'Done', status: 'complete', chapter_id: '' },
  ]
  globalThis.fetch = async (url) => res(String(url).endsWith('/chapters') ? [] : mixed)
  render(<ChapterTree campaignId="c1" onEdit={() => {}} onEditChapter={() => {}} reloadKey={0} />)
  const loose = await screen.findByRole('button', { name: /^Loose/ })
  assert.equal(loose.querySelector('.status'), null)
  assert.equal(screen.getByRole('button', { name: /^Done/ }).querySelector('.status').textContent, 'complete')
})
