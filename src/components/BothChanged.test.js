import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import { resetStore, store } from '../store/store.js'
import { moduleContext } from '../context.js'

const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
})
const text = (id, title, body) => ({ id, type: 'markdown', markdown: { title, body } })

test("65f2k: someone else's changes come into the open room, and mine that lost are kept to put back", async () => {
  let room = { id: 'e1', module_id: 'c1', name: 'Hall', status: 'prepared', rev: 'r0', exits: [], content: [text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')] }
  let n = 0
  let gate = null
  const they = (fields) => { room = { ...room, ...fields, rev: `r${++n}` } }
  const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'PUT') {
      const { rev, ...rest } = JSON.parse(init.body)
      if (gate) await gate
      if (rev !== room.rev) return res({ error: 'stale', current: room }, 409)
      they(rest)
      return res(room)
    }
    if (u.endsWith('/encounters/e1')) return res(room)
    if (u.endsWith('/encounters')) return res([room])
    return res(u.endsWith('/settings') ? {} : [])
  }
  render(<EncounterEditor campaignId="c1" context={moduleContext({ id: 'c1', name: 'M' })} encounterId="e1" />)
  const edit = (i) => {
    fireEvent.click(screen.getAllByRole('button', { name: /^edit / })[i])
    return screen.getAllByRole('textbox', { name: / body$/ }).at(-1)
  }
  await screen.findByLabelText('encounter name')

  they({ content: [text('a', 'Door', 'an iron door'), text('b', 'Rug', 'a rug'), text('c', 'Trap', 'a pit')] })
  let open
  gate = new Promise((r) => (open = r))
  const door = edit(0)
  assert.equal(door.value, 'a door')
  fireEvent.change(door, { target: { value: 'an oak door' } })
  const rug = edit(screen.getAllByRole('button', { name: /^edit / }).length - 1)
  assert.equal(rug.value, 'a rug')
  rug.focus()
  fireEvent.change(rug, { target: { value: 'a red rug' } })
  let saving
  act(() => { saving = store.encounters.flush('c1', 'e1') })
  fireEvent.change(rug, { target: { value: 'a red rug, torn' } }) // typed while the save is on its way
  open()
  await act(() => saving)

  await waitFor(() => assert.match(document.body.textContent, /an iron door.*a pit/s))
  assert.equal(document.activeElement, rug, 'still typing in the same field')
  assert.equal(rug.value, 'a red rug, torn')
  const note = screen.getByTestId('both-changed')
  assert.match(note.textContent, /Door.*text.*an oak door/)
  await act(() => store.encounters.flush('c1', 'e1'))
  assert.deepEqual(room.content.map((c) => c.markdown.body), ['an iron door', 'a red rug, torn', 'a pit'])

  fireEvent.click(screen.getByRole('button', { name: /Use my version/ }))
  await act(() => store.encounters.flush('c1', 'e1'))
  await waitFor(() => assert.equal(room.content[0].markdown.body, 'an oak door'))
  assert.equal(screen.queryByTestId('both-changed'), null)
})
