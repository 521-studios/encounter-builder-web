import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import CampaignDetail from './CampaignDetail.jsx'
import ChapterDetail from './ChapterDetail.jsx'
import { resetStore, saveAll } from '../store/store.js'

// qkv8e: a module's and a chapter's own text and pictures. Saving them with someone else is in mergedSaves.test.js.
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})
const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })

test('the module’s page: a refused save says why there, once, and only tells the app once the page is closed', async (t) => {
  t.mock.method(console, 'error', () => {})
  const told = []
  let [status, error] = [200, '']
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'PUT') return status === 200 ? res({ ...JSON.parse(init.body), rev: 'r' }) : res({ error }, status)
    return res(String(url).endsWith('/settings') ? { party_level: 3 } : [])
  }
  render(<CampaignDetail campaign={{ id: 'm1', kind: 'module', moduleId: 'm1', name: 'Mill', access: 'owner' }} onCampaignChange={() => {}} onClose={() => {}} onSaveError={(what, id, e) => told.push([what, id, e.status])} />)
  await screen.findByLabelText('edition')
  const save = async (level, answer, why = '') => {
    ;[status, error] = [answer, why]
    fireEvent.change(screen.getByLabelText('party level'), { target: { value: level } })
    await act(() => saveAll())
    return screen.queryAllByRole('alert').map((a) => a.textContent)
  }
  const picture = 'couldn’t read the picture you added; choose it again, saved as PNG, or remove it'
  assert.deepEqual(await save('4', 400, picture), [`That wasn’t saved: ${picture}.`])
  const big = 'this text is too big to save; shorten it, or move some of it to a chapter or an encounter'
  assert.deepEqual(await save('5', 413, big), [`That wasn’t saved: ${big}.`])
  assert.deepEqual(told, [])
  assert.deepEqual(await save('6', 500, 'could not save settings'), ['That wasn’t saved: could not save settings.'])
  assert.deepEqual(told.splice(0), [['campaign settings', 'm1', 500]], 'one that failed some other way still raises the banner')
  assert.deepEqual(await save('7', 403, 'not_open'), [], 'the app’s own notice says that one')
  await save('8', 400, picture)
  assert.deepEqual(await save('9', 200), [], 'gone with the next save')
  told.length = 0
  ;[status, error] = [400, picture]
  fireEvent.change(screen.getByLabelText('party level'), { target: { value: '10' } })
  cleanup()
  await waitFor(() => assert.deepEqual(told, [['campaign settings', 'm1', 400]]))
})

const body = '- 2 to the DC\n\nA *cold* hall, then [[Bell Room]].'
const content = [
  { id: 't', type: 'markdown', markdown: { title: 'Introduction', body } },
  { id: 'b', type: 'box_text', markdown: { title: '', body } },
  { id: 'i', type: 'image', image: { key: 'maps/m1/settings/a.png', url: '/maps/m1/settings/a.png', caption: 'The inn', alt: 'An inn' } },
]
const room = { id: 'e2', name: 'Bell Room', content: [], exits: [] }
for (const where of ['module', 'chapter']) {
  for (const access of ['owner', 'read']) {
    test(`${where}, ${access}: the text is drawn as a room’s is: signs kept, formatted, links that open the room`, async () => {
      const opened = []
      globalThis.fetch = async (url) => res(String(url).endsWith('/settings') ? { party_level: 3, content: where === 'module' ? content : undefined } : String(url).endsWith('/encounters') ? [room] : [])
      const readOnly = access === 'read'
      render(where === 'module'
        ? <CampaignDetail campaign={{ id: 'm1', kind: 'module', moduleId: 'm1', name: 'Mill', access }} onCampaignChange={() => {}} onClose={() => {}} onOpenEncounter={(id) => opened.push(id)} />
        : <ChapterDetail campaignId="m1" readOnly={readOnly} chapter={{ id: 'c1', name: 'One', order: 0, content }} onClose={() => {}} onOpenEncounter={(id) => opened.push(id)} />)
      const links = await screen.findAllByRole('link', { name: 'Bell Room' })
      const story = screen.getByTestId('story')
      assert.equal(links.length, 2)
      links.forEach((a) => fireEvent.click(a))
      assert.deepEqual(opened, ['e2', 'e2'])
      assert.deepEqual([...story.querySelectorAll('li')].map((li) => li.textContent.trim()), ['-2 to the DC', '-2 to the DC'])
      assert.deepEqual([...story.querySelectorAll('em')].map((e) => e.textContent), ['cold', 'cold'])
      assert.doesNotMatch(story.textContent, /\*|\[\[/)
      assert.equal(story.querySelector('img').getAttribute('src'), '/maps/m1/settings/a.png')
      assert.equal(story.querySelectorAll('input, textarea, button, select').length > 0, !readOnly)
      if (readOnly) assert.ok(screen.getByText('The inn'))
    })
  }
}
