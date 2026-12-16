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
