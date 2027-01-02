import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor, within } from '@testing-library/react'
import ChapterDetail from './ChapterDetail.jsx'
import CampaignDetail from './CampaignDetail.jsx'
import { moduleContext } from '../context.js'
import { stamp } from '../revs.js'
import { setAnon } from '../api/anon.js'
import { bothChangedRooms } from '../bothChanged.js'
import { resetStore, savedAll, store } from '../store/store.js'

// 65f2k: two people saving one chapter, one module's settings, or its name and book.
const realFetch = globalThis.fetch
const realError = console.error
afterEach(() => {
  cleanup()
  resetStore()
  globalThis.fetch = realFetch
  console.error = realError
})

// A pretend API that checks revs; they(kind, fields) is someone else saving.
function serve() {
  const s = {
    chapter: { id: 'ch1', name: 'One', order: 0, party_level: 3, map_positions: { a: { x: 1, y: 1 }, b: { x: 2, y: 2 } }, rev: 'c0' },
    settings: { party_level: 2, rev: 'none' },
    module: { id: 'm1', name: 'Mill', access: 'owner', source: { name: 'Book' }, rev: 'm0' },
    puts: [], gate: null, lose: false, rooms: [], upload: null,
  }
  let n = 0
  s.they = (kind, fields) => { s[kind] = { ...s[kind], ...fields, rev: `r${++n}` } }
  const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => JSON.stringify(obj) })
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url, 'http://x').pathname.replace('/api/app/modules/m1', '')
    const kind = path === '' ? 'module' : path === '/settings' ? 'settings' : path === '/chapters/ch1' ? 'chapter' : null
    if (init.method === 'PUT') {
      const { rev, ...rest } = JSON.parse(init.body)
      s.puts.push([kind, rev, rest])
      if (s.gate) await s.gate
      if (rev !== s[kind].rev) return res({ error: 'stale', current: s[kind] }, 409)
      const { party_level, party_size, edition, ...kept } = s[kind] // eslint-disable-line no-unused-vars
      s[kind] = kept
      s.they(kind, rest)
      if (s.lose) { s.lose = false; throw new TypeError('Failed to fetch') }
      return res(s[kind])
    }
    if (path.endsWith('/upload-url')) return res({ key: 'maps/new.png', url: 'https://bucket.test', fields: {} })
    if (String(url) === 'https://bucket.test') { await s.upload; return res({}) }
    if (path === '/encounters') return res(s.rooms)
    if (kind) return res(s[kind])
    return res(path === '/chapters' ? [s.chapter] : [])
  }
  return s
}
const ctx = (s) => moduleContext(s.module)
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const box = () => screen.queryByTestId('both-changed')
const chapter = async (s, props) => {
  const view = render(<ChapterDetail campaignId={ctx(s).id} chapter={{ ...(await store.chapters.list(ctx(s).id))[0] }} onClose={() => {}} {...props} />)
  await screen.findByRole('tablist')
  return view
}
const settings = async (s) => {
  const view = render(<CampaignDetail campaign={ctx(s)} onCampaignChange={() => {}} onClose={() => {}} />)
  await screen.findByLabelText('edition')
  return view
}
const flush = { chapter: () => act(() => store.chapters.flush('module:m1', 'ch1')), settings: () => act(() => store.settings.flush('module:m1')), module: () => act(() => store.module.flush('module:m1')) }

test('65f2k: a chapter: different fields combine and go on the page, and my next saves are no clash', async () => {
  const s = serve()
  await chapter(s)
  s.they('chapter', { party_level: 9, order: 4, source: { page: 12 } })
  type('chapter name', 'Mine')
  await flush.chapter()
  assert.deepEqual([s.chapter.name, s.chapter.party_level, s.chapter.order, s.chapter.source.page], ['Mine', 9, 4, 12])
  assert.deepEqual([screen.getByLabelText('party level').value, screen.getByLabelText('chapter page').value], ['9', '12'])
  assert.match(screen.getByTestId('chapter-saved').textContent, /somewhere else/)
  type('chapter name', 'Mine 2')
  await flush.chapter()
  type('party level', '5')
  await flush.chapter()
  assert.deepEqual([s.chapter.name, s.chapter.party_level, s.chapter.order, s.puts.length, box()], ['Mine 2', 5, 4, 4, null])
})

test('65f2k: a chapter: the same field keeps theirs and shows mine; Use mine saves it', async () => {
  const s = serve()
  await chapter(s)
  s.they('chapter', { name: 'Theirs' })
  type('chapter name', 'Mine')
  await flush.chapter()
  assert.equal(s.chapter.name, 'Theirs')
  act(() => screen.getByLabelText('chapter name').blur()) // the page opens with it in use
  assert.equal(screen.getByLabelText('chapter name').value, 'Theirs')
  assert.match(box().textContent, /Chapter name.*Mine/)
  fireEvent.click(within(box()).getByRole('button', { name: 'Use mine: Chapter name' }))
  await flush.chapter()
  assert.deepEqual([s.chapter.name, box()], ['Mine', null])
})

test('65f2k: theirs waits while I type in a field of the page, until I leave it', async () => {
  const s = serve()
  await chapter(s)
  const name = screen.getByLabelText('chapter name')
  act(() => name.focus())
  s.they('chapter', { name: 'Theirs', party_level: 7 })
  type('chapter name', 'Mi')
  await flush.chapter()
  assert.deepEqual([name.value, box(), screen.getByLabelText('party level').value], ['Mi', null, '7'])
  type('chapter name', 'Mine')
  await flush.chapter()
  assert.deepEqual([name.value, s.chapter.name], ['Mine', 'Theirs'])
  act(() => name.blur())
  assert.deepEqual([name.value, s.chapter.name], ['Theirs', 'Theirs'])
  assert.match(box().textContent, /Chapter name.*Mine/)
})

test('65f2k: closing a chapter while theirs waits, or during its save, keeps mine for the banner', async () => {
  const s = serve()
  const view = await chapter(s)
  act(() => screen.getByLabelText('chapter name').focus())
  s.they('chapter', { name: 'Theirs' })
  type('chapter name', 'Mine')
  await flush.chapter()
  view.unmount()
  assert.deepEqual(bothChangedRooms().map((r) => [r.view, r.id, r.changes[0].mine]), [['chapter', 'ch1', 'Mine']])
  resetStore()
  const again = await chapter(s)
  s.they('chapter', { name: 'Theirs 2' })
  type('chapter name', 'Mine 2')
  again.unmount()
  await flush.chapter()
  assert.deepEqual([s.chapter.name, bothChangedRooms()[0].changes[0].mine], ['Theirs 2', 'Mine 2'])
})

test('65f2k: a chapter opened again before its save landed goes on from it', async () => {
  const s = serve()
  const view = await chapter(s)
  let go
  s.gate = new Promise((r) => (go = r))
  type('chapter name', 'Mine')
  view.unmount()
  await chapter(s) // the list still has the old name
  assert.equal(screen.getByLabelText('chapter name').value, 'Mine')
  type('chapter name', 'Mine 2')
  go()
  await flush.chapter()
  assert.deepEqual([s.chapter.name, box()], ['Mine 2', null])
})

test('65f2k: a name cleared to type another is never saved as an older one', async () => {
  const s = serve()
  await chapter(s)
  type('chapter name', 'Mine')
  await flush.chapter()
  s.they('chapter', { party_level: 8 })
  let go
  s.gate = new Promise((r) => (go = r))
  type('party level', '4')
  const saving = flush.chapter()
  type('chapter name', '')
  go()
  await saving
  await flush.chapter()
  assert.equal(s.chapter.name, 'Mine')
  assert.equal(screen.getByLabelText('chapter name').value, '')
})

test('65f2k: settings: different fields combine; one edition over another is named', async () => {
  const s = serve()
  await settings(s)
  s.they('settings', { party_size: 6 })
  type('party level', '4')
  await flush.settings()
  assert.deepEqual([s.settings.party_level, s.settings.party_size, screen.getByLabelText('party size').value, box()], [4, 6, '6', null])
  type('edition', 'legacy')
  await flush.settings()
  assert.equal(s.settings.edition, 'legacy')
  s.they('settings', { party_level: 1 })
  type('party level', '')
  await flush.settings()
  assert.deepEqual([s.settings.party_level, screen.getByLabelText('party level').value], [1, '1'])
  assert.match(box().textContent, /Party level.*you cleared it/)
})

test('65f2k: the first settings two people save: both are kept', async () => {
  const s = serve()
  s.settings = { rev: 'none' }
  await settings(s)
  s.they('settings', { edition: 'legacy' })
  type('party level', '4')
  await flush.settings()
  assert.deepEqual([s.settings.party_level, s.settings.edition, screen.getByLabelText('edition').value], [4, 'legacy', 'legacy'])
})

test('65f2k: a module: a rename and a book combine; the same field keeps theirs and shows mine', async () => {
  const s = serve()
  await settings(s)
  s.they('module', { source: { name: 'Their Book' } })
  type('module name', 'Mine')
  await flush.module()
  assert.deepEqual([s.module.name, s.module.source.name, screen.getByLabelText('book').value], ['Mine', 'Their Book', 'Their Book'])
  s.they('module', { name: 'Theirs' })
  type('module name', 'Mine 2')
  await flush.module()
  assert.deepEqual([s.module.name, screen.getByLabelText('module name').value], ['Theirs', 'Theirs'])
  assert.match(box().textContent, /Name.*Mine 2/)
})

test('65f2k: a save of mine whose answer was lost is no one else', async () => {
  console.error = () => {}
  const s = serve()
  await chapter(s)
  s.lose = true
  type('chapter name', 'Mine')
  await flush.chapter()
  type('chapter name', 'Mine 2')
  await flush.chapter()
  assert.deepEqual([s.chapter.name, box()], ['Mine 2', null])
})

test('65f2k: a change that waits is in the box once the tab is left or the GM signs out', async () => {
  const s = serve()
  await chapter(s)
  act(() => screen.getByLabelText('chapter name').focus())
  s.they('chapter', { name: 'Theirs' })
  type('chapter name', 'Mine')
  let saved
  await act(async () => { saved = await savedAll() })
  assert.equal(saved, false)
  assert.equal(bothChangedRooms()[0].changes[0].mine, 'Mine')
})

test('65f2k: the map: Use mine puts back only the room we both moved', async () => {
  const s = serve()
  s.rooms = [{ id: 'a', chapter_id: 'ch1', name: 'A1', content: [], exits: [{ to_encounter_id: 'b' }] }, { id: 'b', chapter_id: 'ch1', name: 'A2', content: [], exits: [] }]
  await chapter(s, { initialTab: 'map' })
  const room = () => document.querySelector('.react-flow__node[data-id="a"]')
  await waitFor(() => assert.ok(room()))
  await act(() => new Promise((r) => setTimeout(r, 50)))
  s.they('chapter', { map_positions: { a: { x: 700, y: 700 }, b: { x: 900, y: 900 } } })
  const mouse = (t, name, x) => fireEvent(t, new window.MouseEvent(name, { bubbles: true, clientX: x, clientY: x, button: 0, view: window }))
  await act(async () => {
    mouse(room(), 'mousedown', 10)
    mouse(window, 'mousemove', 60)
    mouse(window, 'mousemove', 110)
    await new Promise((r) => setTimeout(r, 30))
    mouse(window, 'mouseup', 110)
  })
  await act(() => savedAll())
  assert.deepEqual(s.chapter.map_positions, { a: { x: 700, y: 700 }, b: { x: 900, y: 900 } })
  const mine = bothChangedRooms()[0].changes[0].mine
  fireEvent.click(within(box()).getByRole('button', { name: 'Use mine: Map layout' }))
  await flush.chapter()
  assert.deepEqual(s.chapter.map_positions, { a: mine, b: { x: 900, y: 900 } })
  assert.equal(box(), null)
})

test('65f2k: an upload that ends after its chapter was closed and opened again keeps what was typed there', async () => {
  const s = serve()
  globalThis.createImageBitmap = async () => ({ width: 12, height: 9, close() {} })
  try {
    let go
    s.upload = new Promise((r) => (go = r))
    const view = await chapter(s, { initialTab: 'map' })
    fireEvent.change(screen.getByLabelText(/Upload map image/), { target: { files: [new File(['x'], 'm.png', { type: 'image/png' })] } })
    await act(() => new Promise((r) => setTimeout(r, 20)))
    view.unmount()
    await chapter(s)
    type('chapter name', 'Mine')
    go()
    await act(() => new Promise((r) => setTimeout(r, 20)))
    await flush.chapter()
    assert.deepEqual([s.chapter.name, s.chapter.map_image?.key], ['Mine', 'maps/new.png'])
    type('chapter name', 'Mine 2')
    await flush.chapter()
    assert.deepEqual([s.chapter.name, s.chapter.map_image?.key, box()], ['Mine 2', 'maps/new.png', null])
  } finally {
    delete globalThis.createImageBitmap
  }
})

test('65f2k: a chapter opened from a list read before my save shows that save, which is no one else', async () => {
  const s = serve()
  const old = { ...(await store.chapters.list('module:m1'))[0] }
  const view = await chapter(s)
  type('chapter name', 'Mine')
  await flush.chapter()
  view.unmount()
  await chapter(s, { chapter: old })
  assert.equal(screen.getByLabelText('chapter name').value, 'Mine')
  type('chapter name', 'Mine 2')
  await flush.chapter()
  assert.deepEqual([s.chapter.name, box()], ['Mine 2', null])
})

test('65f2k: a name saved with its answer lost, then cleared to type another, is never put back to the older one', async () => {
  console.error = () => {}
  const s = serve()
  await settings(s)
  s.lose = true
  type('module name', 'Mine')
  await flush.module()
  type('module name', '')
  type('book', 'New Book')
  await flush.module()
  assert.deepEqual([s.module.name, s.module.source.name], ['Mine', 'New Book'])
})

test('65f2k: a module opened from a list read before my rename shows that rename, which is no one else', async () => {
  const s = serve()
  const old = moduleContext(stamp({ ...s.module }))
  const open = async () => { const v = render(<CampaignDetail campaign={old} onCampaignChange={() => {}} onClose={() => {}} />); await screen.findByLabelText('edition'); return v }
  const view = await open()
  type('module name', 'Mine')
  await flush.module()
  view.unmount()
  await open()
  assert.equal(screen.getByLabelText('module name').value, 'Mine')
  type('module name', 'Mine 2')
  await flush.module()
  assert.deepEqual([s.module.name, box()], ['Mine 2', null])
})

test('65f2k: a name deleted letter by letter stays as it was saved', async () => {
  const s = serve()
  const view = await settings(s)
  for (const v of ['Mil', 'M', '']) type('module name', v)
  await flush.module()
  assert.equal(s.module.name, 'Mill')
  view.unmount()
  await chapter(s)
  for (const v of ['On', 'O', '']) type('chapter name', v)
  await flush.chapter()
  assert.equal(s.chapter.name, 'One')
})

test('65f2k: my name that failed to save, and lost to theirs, is not sent again once the field is cleared', async () => {
  console.error = () => {}
  const s = serve()
  await settings(s)
  act(() => screen.getByLabelText('module name').focus())
  s.they('module', { name: 'Theirs' })
  type('module name', 'Mine')
  await flush.module()
  const real = globalThis.fetch
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch') }
  type('module name', 'Mine 2')
  await flush.module()
  globalThis.fetch = real
  act(() => screen.getByLabelText('module name').blur())
  type('module name', '')
  type('book', 'New Book')
  await flush.module()
  assert.deepEqual([s.module.name, s.module.source.name], ['Theirs', 'New Book'])
})

test('65f2k: with no sign-in, a name deleted letter by letter stays as it was last saved', async () => {
  setAnon(true)
  try {
    const ch = await store.chapters.create('local', { name: 'One', order: 0 })
    render(<ChapterDetail campaignId="local" chapter={ch} onClose={() => {}} />)
    await screen.findByRole('tablist')
    type('chapter name', 'Two')
    await act(() => store.chapters.flush('local', ch.id))
    for (const v of ['Tw', 'T', '']) type('chapter name', v)
    await act(() => store.chapters.flush('local', ch.id))
    assert.equal((await store.chapters.list('local'))[0].name, 'Two')
  } finally {
    setAnon(false)
    window.localStorage.clear()
  }
})

// qkv8e: a module's or a chapter's own text and pictures.
for (const what of ['settings', 'chapter']) {
  const row = (id, body) => ({ id, type: 'markdown', markdown: { title: id, body } })
  const open = (s, props) => (what === 'settings' ? settings(s) : chapter(s, props))
  const edit = (title, body) => {
    const r = document.querySelector(`#content-item-${title}`)
    if (!r.querySelector('textarea')) fireEvent.click(within(r).getByRole('button', { name: /^edit/i }))
    fireEvent.change(r.querySelector('textarea'), { target: { value: body } })
  }
  const bodies = (s) => s[what].content?.map((c) => c.markdown?.body ?? c.image.key)

  test(`qkv8e: ${what}: two people’s rows combine, and the same row is named with both texts kept`, async () => {
    const s = serve()
    s[what].content = [row('a', 'A'), row('b', 'B')]
    await open(s)
    act(() => document.activeElement.blur()) // the chapter's name has it: a clash waits while a field does
    s.they(what, { content: [row('a', 'A'), row('b', 'theirs'), row('c', 'C')] })
    edit('a', 'mine')
    await flush[what]()
    assert.deepEqual([bodies(s), box()], [['mine', 'theirs', 'C'], null])
    assert.ok(screen.getByText('C'))
    s.they(what, { content: [row('a', 'other'), row('b', 'theirs'), row('c', 'C')] })
    edit('a', 'mine again')
    await flush[what]()
    assert.match(box().textContent, /Text “a”.*mine again/)
    fireEvent.click(within(box()).getByRole('button', { name: /^Use mine/ }))
    await flush[what]()
    assert.deepEqual(bodies(s), ['mine again', 'theirs', 'C'])
  })

  test(`qkv8e: ${what}: a title being typed keeps its last space when someone else’s row comes in`, async () => {
    const s = serve()
    s[what].content = [row('a', 'A'), row('b', 'B')]
    await open(s)
    fireEvent.click(within(document.querySelector('#content-item-a')).getByRole('button', { name: /^edit/i }))
    const title = screen.getByLabelText('section title')
    act(() => title.focus())
    s.they(what, { content: [row('a', 'A'), row('b', 'theirs')] })
    fireEvent.change(title, { target: { value: 'The ' } })
    await flush[what]()
    assert.deepEqual([title.value, bodies(s)], ['The ', ['A', 'theirs']])
    assert.ok(screen.getByText('theirs'))
  })

  test(`qkv8e: ${what}: + Add offers text, box text and a picture; an upload keeps what’s typed meanwhile`, async () => {
    const s = serve()
    const realConfirm = window.confirm
    const realBitmap = globalThis.createImageBitmap
    globalThis.createImageBitmap = async () => ({ width: 4, height: 3, close() {} })
    let done
    s.upload = new Promise((r) => (done = r))
    window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
    window.HTMLDialogElement.prototype.close ??= function () { this.open = false }
    try {
      await open(s)
      fireEvent.click(screen.getByTestId('add-content'))
      const dialog = document.querySelector('.challenge-dialog')
      assert.deepEqual([...dialog.querySelectorAll('.challenge-type')].map((b) => b.textContent), ['Text', 'Box text', 'Image'])
      fireEvent.click(within(dialog).getByText('Image'))
      const story = screen.getByTestId('story')
      fireEvent.change(story.querySelector('input[type=file]'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
      type('image caption', 'The inn')
      await act(async () => { done(); await new Promise((r) => setTimeout(r, 20)) })
      await flush[what]()
      assert.deepEqual(s[what].content[0].image, { key: 'maps/new.png', caption: 'The inn', alt: '' })
      assert.equal(story.querySelector('img').getAttribute('src'), '/maps/new.png')
      window.confirm = () => true
      fireEvent.click(story.querySelector('.remove-x-abs'))
      await flush[what]()
      assert.deepEqual(s[what].content, [])
    } finally {
      globalThis.createImageBitmap = realBitmap
      window.confirm = realConfirm
    }
  })
}

test('qkv8e: a party or a name edit sends the text as it was', async () => {
  const s = serve()
  const content = [{ id: 'a', type: 'markdown', markdown: { title: 'Credits', body: 'By Ann' } }]
  s.chapter.content = s.settings.content = content
  await chapter(s)
  type('chapter name', 'Two')
  await flush.chapter()
  assert.deepEqual(s.chapter.content, content)
  cleanup()
  await settings(s)
  type('party level', '7')
  await flush.settings()
  assert.deepEqual(s.settings.content, content)
})

for (const initialTab of ['map', 'config']) {
  test(`qkv8e: an upload that answers after its chapter was opened again (${initialTab}) keeps what’s typed there`, async () => {
    const s = serve()
    s.chapter.content = [{ id: 'i', type: 'image', image: { key: '' } }]
    const realBitmap = globalThis.createImageBitmap
    globalThis.createImageBitmap = async () => ({ width: 4, height: 3, close() {} })
    let done
    s.upload = new Promise((r) => (done = r))
    try {
      const view = await chapter(s)
      fireEvent.change(screen.getByTestId('story').querySelector('input[type=file]'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
      await act(() => new Promise((r) => setTimeout(r, 20)))
      view.unmount()
      await chapter(s, { initialTab })
      type('chapter name', 'Typed after')
      await act(async () => { done(); await new Promise((r) => setTimeout(r, 20)) })
      await flush.chapter()
      assert.deepEqual([s.chapter.name, s.chapter.content[0].image.key], ['Typed after', 'maps/new.png'])
    } finally {
      globalThis.createImageBitmap = realBitmap
    }
  })
}
