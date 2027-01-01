import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/react'
import EncounterEditor from './EncounterEditor.jsx'
import BothChanged from './BothChanged.jsx'
import { registerContext, resetStore, savedAll, store } from '../store/store.js'
import { moduleContext } from '../context.js'
import { resetPartyTreasure } from '../partyTreasure.js'
import { bothChangedRooms } from '../bothChanged.js'

const realFetch = globalThis.fetch
const realConfirm = window.confirm
afterEach(() => {
  cleanup()
  resetStore()
  resetPartyTreasure()
  globalThis.fetch = realFetch
  window.confirm = realConfirm
})
const text = (id, title, body) => ({ id, type: 'markdown', markdown: { title, body } })


// A room on a pretend API that checks revs; they() is someone else saving it.
function serve(content, over = {}) {
  const s = { room: { id: 'e1', module_id: 'c1', name: 'Hall', status: 'prepared', rev: 'r0', exits: [], content, ...over }, gate: null, released: 0 }
  let n = 0
  s.they = (fields) => { s.room = { ...s.room, ...fields, rev: `r${++n}` } }
  const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (/\/release/.test(u) && s.gaps) return res({ error: 'x', incomplete: [] }, 422)
    if (/\/release/.test(u)) return res((s.released++, { ...s.room, status: 'released' }))
    if (init.method === 'PUT') {
      const { rev, ...rest } = JSON.parse(init.body)
      if (s.gate) await s.gate
      if (rev !== s.room.rev) return res({ error: 'stale', current: { ...s.room, ...(u.includes('/runs/') && { run_id: 'r' }) } }, 409)
      if (!u.includes('/runs/')) s.they({ ...rest, content: [...rest.content, ...(s.gear || []).filter((g) => !rest.content.some((c) => c.id === g.id))] })
      if (s.lose) { s.lose = false; throw new TypeError('Failed to fetch') }
      return res(s.room)
    }
    if (u.endsWith('/api/app/me')) return res({ sub: 'gm', party_treasure: true, combat_push: true })
    if (u.endsWith('/encounters/e1')) return res(s.room)
    if (u.endsWith('/encounters')) return res([s.room])
    return res(u.endsWith('/settings') ? {} : [])
  }
  s.bodies = () => s.room.content.map((c) => c.markdown.body)
  return s
}
const open = async (cid = 'c1', context = moduleContext({ id: 'c1', name: 'M' })) => {
  const view = render(<EncounterEditor campaignId={cid} context={context} encounterId="e1" />)
  await screen.findByLabelText('encounter name')
  await waitFor(() => screen.getAllByRole('button', { name: /^edit / }))
  return view
}
const edit = (id) => {
  const row = document.getElementById(`content-item-${id}`)
  fireEvent.click(row.querySelector('button[aria-label^="edit "]'))
  const el = row.querySelector('textarea')
  el.focus()
  return el
}
const type = (el, value) => fireEvent.change(el, { target: { value } })
const flush = (cid = 'c1') => act(() => store.encounters.flush(cid, 'e1'))
const box = () => screen.queryByTestId('both-changed')

test('65f2k: changes from somewhere else come in, and the row being typed in waits until it is left', async () => {
  const s = serve([text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')])
  await open()
  const door = edit('a')
  s.they({ notes: 'theirs', content: [text('a', 'Door', 'an iron door'), text('b', 'Rug', 'a rug'), text('c', 'Trap', 'a pit')] })
  let go
  s.gate = new Promise((r) => (go = r))
  type(door, 'an oak door')
  let saving
  act(() => { saving = store.encounters.flush('c1', 'e1') })
  type(door, 'an oak door, stuck') // typed while the save is on its way
  go()
  await act(() => saving)
  assert.match(document.body.textContent, /a pit/)
  assert.deepEqual([document.activeElement === door, door.value, Boolean(box())], [true, 'an oak door, stuck', false], 'still mine while I type')
  assert.match(screen.getByTestId('save-state').textContent, /somewhere else/)
  type(door, 'an oak door, stuck fast')
  await flush()
  assert.deepEqual(s.bodies(), ['an iron door', 'a rug', 'a pit'])
  assert.equal(s.room.notes, 'theirs')

  act(() => door.blur())
  assert.equal(door.value, 'an iron door')
  assert.match(box().textContent, /Markdown section “Door”, text.*an oak door, stuck fast/)
  type(edit('b'), 'a red rug')
  await flush()
  assert.deepEqual(s.bodies(), ['an iron door', 'a red rug', 'a pit'])
  type(door, 'an iron door, open') // theirs, changed further, is no conflict
  await flush()
  assert.equal(s.bodies()[0], 'an iron door, open')

  window.confirm = () => true // it has changed since
  fireEvent.click(screen.getByRole('button', { name: /^Use mine/ }))
  await flush()
  assert.deepEqual([s.bodies()[0], Boolean(box())], ['an oak door, stuck fast', false])
  assert.ok(document.getElementById('content-item-a').contains(document.activeElement), 'focus goes to the row')
})

test('65f2k: closing the room keeps what lost, for when it is opened again', async () => {
  const s = serve([text('a', 'Door', 'a door')])
  const view = await open()
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door')] })
  type(door, 'an oak door')
  view.unmount()
  await flush()
  await waitFor(() => assert.equal(bothChangedRooms().length, 1))
  assert.equal(s.bodies()[0], 'an iron door')
  await open()
  assert.match(box().textContent, /an oak door/)
  fireEvent.click(screen.getByRole('button', { name: 'Keep the other' }))
  assert.deepEqual([Boolean(box()), bothChangedRooms()], [false, []])
})

test('65f2k: closing while the row still waits keeps it too', async () => {
  const s = serve([text('a', 'Door', 'a door')])
  const view = await open()
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door')] })
  type(door, 'an oak door')
  await flush()
  assert.ok(!box())
  view.unmount()
  assert.equal(bothChangedRooms()[0].changes[0].mine, 'an oak door')
  assert.equal(await savedAll(500), false, 'signing out asks first')
  await flush()
  assert.equal(s.bodies()[0], 'an iron door')
})

test("65f2k: nothing is released with changes the GM hasn't seen, or has yet to choose between", async () => {
  registerContext('r', { moduleId: 'c1', runId: 'r' })
  resetPartyTreasure()
  window.confirm = () => true
  const s = serve([text('a', 'Door', 'a door')], { status: 'complete' })
  await open('r', { kind: 'run', runId: 'r', letsRollGameId: 'g1', partyId: 'p1' })
  const release = () => screen.findByRole('button', { name: 'Release to party' }).then((b) => act(async () => fireEvent.click(b)))
  s.they({ content: [text('a', 'Door', 'an iron door')] })
  const door = edit('a')
  type(door, 'an oak door')
  await flush('r')
  await release()
  await screen.findByText(/^Not released: this was also changed/)
  assert.match(box().textContent, /an oak door/)
  fireEvent.click(screen.getByRole('button', { name: 'Keep the other' }))
  await flush('r')
  s.they({ notes: 'theirs' }) // now something they'd only find out about after the release
  await release()
  await screen.findByText(/^Not released: this was also changed/)
  assert.deepEqual([s.released, s.room.notes], [0, 'theirs'])
  await release()
  await waitFor(() => assert.equal(s.released, 1))
})

const gearLine = { id: 'g', type: 'treasure', treasure: { ref: { json: { name: 'Sword', value_cp: 100 } }, qty: 1, from_creature: 'm' } }

// Starts a save that waits, runs `during`, then lets it land.
async function saving(s, during) {
  let go
  s.gate = new Promise((r) => (go = r))
  let done
  act(() => { done = store.encounters.flush('c1', 'e1') })
  await during()
  go()
  s.gate = null
  await act(() => done)
}

test('65f2k: text typed while a merging save is on its way is still saved', async () => {
  const s = serve([text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')])
  await open()
  const rug = edit('b')
  s.they({ notes: 'theirs' })
  type(rug, 'a red rug')
  await saving(s, () => type(rug, 'a red rug, torn'))
  await flush()
  assert.deepEqual([rug.value, s.bodies()[1], s.room.notes, Boolean(box())], ['a red rug, torn', 'a red rug, torn', 'theirs', false])
})

test('65f2k: a room closed during its save keeps what lost, though the GM is typing in another field', async () => {
  const s = serve([text('a', 'Door', 'a door')])
  const view = await open()
  s.they({ name: 'Their hall' })
  type(screen.getByLabelText('encounter name'), 'My hall')
  const other = document.body.appendChild(document.createElement('div'))
  other.className = 'editor'
  await saving(s, () => {
    view.unmount()
    other.append(document.createElement('input'))
    other.firstChild.focus()
  })
  other.remove()
  assert.deepEqual([s.room.name, bothChangedRooms()[0]?.changes[0].mine], ['Their hall', 'My hall'])
})

test('65f2k: deleting the row that waits deletes it', async () => {
  const s = serve([text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')])
  await open()
  window.confirm = () => true
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door'), text('b', 'Rug', 'a rug')] })
  type(door, 'an oak door')
  await flush()
  fireEvent.click(document.getElementById('content-item-a').querySelector('button[aria-label^="Remove"], button[aria-label^="remove"]'))
  await flush()
  assert.deepEqual(s.bodies(), ['a rug'])
  assert.match(box().textContent, /an oak door/)
})

test("65f2k: Use mine while a save is on its way isn't undone by it", async () => {
  const s = serve([text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')])
  await open()
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door'), text('b', 'Rug', 'a rug')] })
  type(door, 'an oak door')
  await flush()
  act(() => door.blur())
  type(edit('b'), 'a red rug')
  s.they({ notes: 'theirs' })
  await saving(s, () => fireEvent.click(screen.getByRole('button', { name: /^Use mine/ })))
  await flush()
  assert.deepEqual([s.bodies(), s.room.notes, Boolean(box())], [['an oak door', 'a red rug'], 'theirs', false])
})

test("65f2k: a gear line the API adds is not someone else's change", async () => {
  registerContext('r', { moduleId: 'c1', runId: 'r' })
  resetPartyTreasure()
  window.confirm = () => true
  const s = serve([text('a', 'Door', 'a door')], { status: 'complete' })
  s.gaps = true
  await open('r', { kind: 'run', runId: 'r', letsRollGameId: 'g1', partyId: 'p1' })
  s.gear = [gearLine]
  const release = async () => act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Release to party' })))
  await release()
  await screen.findByRole('button', { name: 'Release to party' })
  s.gaps = false
  await release()
  await waitFor(() => assert.equal(s.released, 1))
  assert.equal(screen.queryByText(/changed somewhere else/), null)
})

test('65f2k: a gear line in a save whose answer was lost is not someone else either', async () => {
  const s = serve([text('a', 'Door', 'a door')])
  await open()
  s.gear = [gearLine]
  s.lose = true
  const name = screen.getByLabelText('encounter name')
  type(name, 'Hall 1')
  await flush()
  type(name, 'Hall 12')
  await flush()
  assert.deepEqual([s.room.name, s.room.content.length], ['Hall 12', 2])
  assert.equal(screen.queryByText(/somewhere else/), null)
})

test('a loot line deleted while a save is on its way stays deleted', async () => {
  const s = serve([text('a', 'Door', 'a door'), gearLine])
  await open()
  window.confirm = () => true
  type(screen.getByLabelText('encounter name'), 'Hall 1')
  await saving(s, () => fireEvent.click(document.getElementById('content-item-g').querySelector('button[aria-label^="Remove"], button[aria-label^="remove"]')))
  await flush()
  assert.deepEqual([s.room.content.map((c) => c.id), Boolean(document.getElementById('content-item-g'))], [['a'], false])
})

test("65f2k: a row they delete while I'm in it leaves my text in the box", async () => {
  const s = serve([text('a', 'Door', 'a door'), text('b', 'Rug', 'a rug')])
  await open()
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door'), text('b', 'Rug', 'a rug')] })
  type(door, 'an oak door')
  await flush()
  s.they({ content: [text('b', 'Rug', 'a rug')] })
  type(screen.getByLabelText('encounter name'), 'Hall 1')
  await flush()
  assert.match(box().textContent, /Markdown section.*an oak door.*removed somewhere else/)
})

test("65f2k: leaving the row that waits doesn't make my own lost save someone else's", async () => {
  const s = serve([text('a', 'Door', 'a door')])
  await open()
  const door = edit('a')
  s.they({ content: [text('a', 'Door', 'an iron door')] })
  type(door, 'an oak door')
  await flush()
  const name = screen.getByLabelText('encounter name')
  type(name, 'Hall 1')
  s.lose = true
  await flush()
  act(() => door.blur())
  type(name, 'Hall 12')
  await flush()
  assert.equal(s.room.name, 'Hall 12')
  assert.doesNotMatch(box().textContent, /Room name/)
})

const line = { path: ['name'], mine: 'Mine', saved: 'Theirs' }
const draw = (changes, onUseMine = () => {}) => (
  <>
    <input aria-label="left" />
    <select aria-label="list" />
    <BothChanged changes={changes} labels={{ name: 'Name' }} onUseMine={onUseMine} onKeepOther={() => {}} />
  </>
)
const tick = () => act(() => new Promise((r) => setTimeout(r, 5)))

test('9ivcj: a line that comes during a press waits until the press is over', async () => {
  const { rerender } = render(draw([]))
  for (const end of ['mouseUp', 'contextMenu', 'change', 'keyDown', 'dragEnd']) {
    fireEvent.mouseDown(document.body)
    window.dispatchEvent(new window.Event('change')) // no element: not a list
    screen.getByLabelText('left').dispatchEvent(new window.Event('change', { bubbles: true })) // the field typed in, as it's left
    rerender(draw([line]))
    await tick()
    assert.equal(box(), null, 'the page stays put')
    screen.getByLabelText('list').dispatchEvent(new window.Event(end.toLowerCase(), { bubbles: true }))
    assert.equal(box(), null, 'until the click is through')
    await tick()
    assert.ok(box(), end)
    rerender(draw([]))
    assert.equal(box(), null)
  }
})

test('9ivcj: with nothing pressed it shows at once, and what its own button does shows at the click', () => {
  const { rerender } = render(draw([]))
  rerender(draw([line], () => rerender(draw([]))))
  const use = screen.getByText('Use mine')
  fireEvent.mouseDown(use)
  fireEvent.mouseUp(use)
  fireEvent.click(use)
  assert.equal(box(), null)
})

test("9ivcj: a line that comes as Keep the other is pressed isn't dropped unseen, and Use mine takes what was typed last", async () => {
  const s = serve([text('a', 'One', 'x'), text('b', 'Two', 'y')])
  await open()
  const clash = (fields, mine, el) => {
    act(() => el.focus())
    type(el, mine)
    s.they(fields)
    return flush()
  }
  const name = screen.getByLabelText('encounter name')
  await clash({ name: 'Their hall' }, 'My hall', name)
  act(() => name.blur())
  assert.match(box().textContent, /My hall/)

  const press = (button, leave) => {
    fireEvent.mouseDown(button)
    act(() => leave.blur())
    fireEvent.mouseUp(button)
    fireEvent.click(button)
    return tick()
  }
  edit('b')
  const body = document.querySelector('#content-item-b textarea')
  await clash({ content: [s.room.content[0], text('b', 'Two', 'theirs')] }, 'typed, never shown', body)
  assert.doesNotMatch(box().textContent, /never shown/, 'it waits while I type')
  await press(screen.getByRole('button', { name: 'Keep the other' }), body)
  assert.match(box().textContent, /typed, never shown/)
  assert.doesNotMatch(box().textContent, /My hall/)

  await clash({ content: [s.room.content[0], text('b', 'Two', 'theirs again')] }, 'typed last', body)
  await press(screen.getByRole('button', { name: /^Use mine/ }), body)
  await flush()
  assert.equal(s.room.content[1].markdown.body, 'typed last')
})
