import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react'
import ChapterDetail from './ChapterDetail.jsx'
import { mapSaveFields, resetStore, store, saveAll, flushState, chKey } from '../store/store.js'
import { setAnon } from '../api/anon.js'

// ChapterDetail routes settings/encounters through the store's api backend → client.js
// request() → global fetch. Stub fetch (the seam store.test.js uses) instead of a
// per-component DI bag; render for real via @testing-library/react (like ChapterMap.test).
const realFetch = globalThis.fetch
afterEach(() => {
  cleanup()
  resetStore()
  setAnon(false)
  globalThis.fetch = realFetch
})

const res = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (obj == null ? '' : JSON.stringify(obj)) })
const chapter = { id: 'ch1', name: 'Chapter One', order: 0, party_level: 5, party_size: 4 }

// Mount with settings + an empty encounters list stubbed; the tab structure doesn't
// need populated encounters (empty renders each panel's empty state).
function mountChapterDetail({ encounters = [], ...extra } = {}) {
  setAnon(false)
  globalThis.fetch = async (url) => {
    const u = String(url)
    if (u.endsWith('/settings')) return res({ party_level: 3, party_size: 4 })
    if (u.endsWith('/encounters')) return res(encounters)
    return res({})
  }
  render(<ChapterDetail campaignId="c1" chapter={chapter} onClose={() => {}} onOpenEncounter={() => {}} {...extra} />)
}

test('ChapterDetail: initialTab="map" opens on the Map tab (muz0.8 room view -> chapter map)', async () => {
  mountChapterDetail({ initialTab: 'map' })
  assert.equal((await screen.findByRole('tab', { name: 'Map' })).getAttribute('aria-selected'), 'true')
  assert.equal(screen.queryByLabelText('party level'), null)
})

test('ChapterDetail: Config is the default tab and shows the party fields (Summary/Map not mounted)', async () => {
  mountChapterDetail()
  await screen.findByRole('tablist') // past the Loading… gate (settings resolved)
  assert.ok(screen.getByLabelText('party level'))
  assert.ok(screen.getByLabelText('party size'))
  assert.equal(screen.queryByTestId('treasure-rollup'), null) // other panels are conditional
  assert.equal(screen.queryByTestId('chapter-map'), null)
})

test('ChapterDetail: switching tabs swaps the panel — Summary→rollup, Map→map, Config hides', async () => {
  mountChapterDetail()
  await screen.findByRole('tablist')

  fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
  assert.ok(screen.getByTestId('treasure-rollup'))
  assert.equal(screen.queryByLabelText('party level'), null) // Config panel unmounted

  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  assert.ok(screen.getByTestId('chapter-map'))
  assert.equal(screen.queryByTestId('treasure-rollup'), null) // Summary panel unmounted
})

// muz0.2: the chapter's map_image reaches the Map tab.
test('ChapterDetail: the Map tab renders the chapter map_image', async () => {
  setAnon(false)
  globalThis.fetch = async (url) => (String(url).endsWith('/settings') ? res({ party_level: 3, party_size: 4 }) : res([]))
  const withImage = { ...chapter, map_image: { key: 'maps/c1/ch1/x.png', url: 'https://e.test/x.png', width: 800, height: 600 } }
  render(<ChapterDetail campaignId="c1" chapter={withImage} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  assert.equal(screen.getByAltText('Chapter map').getAttribute('src'), 'https://e.test/x.png')
})

// muz0.3: rotating the map image saves map_image (with the transform) AND the current
// map_positions in one PUT, so a later positions save can't drop a pending image edit.
test('ChapterDetail: rotating the map image PUTs map_image + current map_positions', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'PUT') { puts.push(JSON.parse(init.body)); return res({ ...chapter, ...JSON.parse(init.body) }) }
    if (u.endsWith('/settings')) return res({ party_level: 3, party_size: 4 })
    if (u.endsWith('/encounters')) return res([])
    return res({})
  }
  const withImage = { ...chapter, map_positions: { a: { x: 1, y: 2 } }, map_image: { key: 'maps/c1/ch1/x.png', url: 'https://e.test/x.png', width: 800, height: 600 } }
  render(<ChapterDetail campaignId="c1" chapter={withImage} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  fireEvent.click(screen.getByRole('button', { name: /Rotate 90°/ }))
  await store.chapters.flush('c1', 'ch1')
  assert.equal(puts.length, 1)
  assert.deepEqual(puts[0].map_positions, { a: { x: 1, y: 2 } })
  assert.equal(puts[0].map_image.rotation, 90)
  assert.equal(puts[0].map_image.scale, 1)
  assert.equal(puts[0].map_image.key, 'maps/c1/ch1/x.png')
  assert.equal('url' in puts[0].map_image, false) // GET-only field never goes back
})

// A second rotate must build on the first (setMapImage reflects the saved transform).
test('ChapterDetail: rotating twice saves 180, not 90 again', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url)
    if (init.method === 'PUT') { puts.push(JSON.parse(init.body)); return res({ ...chapter, ...JSON.parse(init.body) }) }
    if (u.endsWith('/settings')) return res({ party_level: 3, party_size: 4 })
    if (u.endsWith('/encounters')) return res([])
    return res({})
  }
  const withImage = { ...chapter, map_image: { key: 'maps/c1/ch1/x.png', url: 'https://e.test/x.png', width: 800, height: 600 } }
  render(<ChapterDetail campaignId="c1" chapter={withImage} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  fireEvent.click(screen.getByRole('button', { name: /Rotate 90°/ }))
  fireEvent.click(screen.getByRole('button', { name: /Rotate 90°/ }))
  await store.chapters.flush('c1', 'ch1')
  assert.equal(puts.at(-1).map_image.rotation, 180)
})

// 65f2k: every save sends the whole chapter, so a field it lacks can't be taken for one cleared.
test('ChapterDetail: a chapter without a map image says so', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = async (url, init = {}) => {
    if (init.method === 'PUT') { puts.push(JSON.parse(init.body)); return res({}) }
    return String(url).endsWith('/settings') ? res({ party_level: 3, party_size: 4 }) : res([])
  }
  render(<ChapterDetail campaignId="c1" chapter={chapter} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.change(screen.getByLabelText('party level'), { target: { value: '6' } })
  await store.chapters.flush('c1', 'ch1')
  assert.ok(puts.length >= 1)
  assert.equal(puts.at(-1).map_image, null)
})

test('mapSaveFields: a positions-only save still carries the current image, in its write shape', () => {
  const img = { key: 'k', url: 'https://e.test/x.png', width: 800, height: 600, rotation: 90, scale: 0.5 }
  assert.deepEqual(mapSaveFields({ a: { x: 1, y: 2 } }, img), {
    map_positions: { a: { x: 1, y: 2 } },
    map_image: { key: 'k', width: 800, height: 600, rotation: 90, scale: 0.5 },
  })
  assert.deepEqual(mapSaveFields({ a: { x: 1, y: 2 } }, null), { map_positions: { a: { x: 1, y: 2 } }, map_image: null })
})

test('ChapterDetail: opening a different chapter re-seeds the map image', async () => {
  setAnon(false)
  globalThis.fetch = async (url) => (String(url).endsWith('/settings') ? res({ party_level: 3, party_size: 4 }) : res([]))
  const img = (u) => ({ key: u, url: `https://e.test/${u}`, width: 10, height: 10 })
  const props = { campaignId: 'c1', onClose: () => {}, onOpenEncounter: () => {} }
  const { rerender } = render(<ChapterDetail key="ch1" {...props} chapter={{ ...chapter, map_image: img('a.png') }} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  assert.equal(screen.getByAltText('Chapter map').getAttribute('src'), 'https://e.test/a.png')
  rerender(<ChapterDetail key="ch2" {...props} chapter={{ ...chapter, id: 'ch2', map_image: img('b.png') }} />)
  fireEvent.click(await screen.findByRole('tab', { name: 'Map' }))
  assert.equal((await screen.findByAltText('Chapter map')).getAttribute('src'), 'https://e.test/b.png')
})

// muz0.5: upload / replace / remove the map image from the Map tab.
function mapTabFetch(puts) {
  return async (url, init = {}) => {
    const u = String(url)
    if (u.endsWith('/map-image/upload-url')) return res({ key: 'maps/c1/ch1/new.png', url: 'https://bucket.test', fields: { key: 'maps/c1/ch1/new.png' } })
    if (u === 'https://bucket.test') return { ok: true, status: 204, text: async () => '' }
    if (init.method === 'PUT') { puts.push(JSON.parse(init.body)); return res({ ...chapter, ...JSON.parse(init.body) }) }
    if (u.endsWith('/settings')) return res({ party_level: 3, party_size: 4 })
    if (u.endsWith('/encounters')) return res([])
    return res({})
  }
}

test('ChapterDetail: uploading a map image saves it (write shape) with the positions', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = mapTabFetch(puts)
  globalThis.createImageBitmap = async () => ({ width: 1200, height: 900, close() {} })
  try {
    render(<ChapterDetail campaignId="c1" chapter={{ ...chapter, map_positions: { a: { x: 1, y: 2 } } }} onClose={() => {}} onOpenEncounter={() => {}} />)
    await screen.findByRole('tablist')
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
    fireEvent.change(screen.getByLabelText(/Upload map image/), { target: { files: [new File(['x'], 'm.png', { type: 'image/png' })] } })
    await screen.findByLabelText(/Replace map image/) // the control flips once the image is set
    await store.chapters.flush('c1', 'ch1')
    assert.deepEqual(puts.at(-1).map_image, { key: 'maps/c1/ch1/new.png', width: 1200, height: 900, rotation: 0, scale: 1 })
    assert.deepEqual(puts.at(-1).map_positions, { a: { x: 1, y: 2 } })
  } finally {
    delete globalThis.createImageBitmap
  }
})

test('ChapterDetail: removing the map image PUTs map_image: null', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = mapTabFetch(puts)
  const withImage = { ...chapter, map_image: { key: 'maps/c1/ch1/x.png', url: '/maps/c1/ch1/x.png', width: 800, height: 600 } }
  render(<ChapterDetail campaignId="c1" chapter={withImage} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  fireEvent.click(screen.getByRole('button', { name: 'Remove map image' }))
  await store.chapters.flush('c1', 'ch1')
  assert.equal(puts.at(-1).map_image, null)
  assert.ok(screen.getByLabelText(/Upload map image/))
})

test('ChapterDetail: a failed upload shows the error and saves nothing', async () => {
  setAnon(false)
  const puts = []
  globalThis.fetch = mapTabFetch(puts)
  render(<ChapterDetail campaignId="c1" chapter={chapter} onClose={() => {}} onOpenEncounter={() => {}} />)
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
  fireEvent.change(screen.getByLabelText(/Upload map image/), { target: { files: [new File(['x'], 'm.gif', { type: 'image/gif' })] } })
  assert.match((await screen.findByRole('alert')).textContent, /PNG, JPEG or WebP/)
  assert.equal(puts.length, 0)
})

test('ChapterDetail: the no-account builder has no map upload', async () => {
  mountChapterDetail()
  setAnon(true)
  fireEvent.click(await screen.findByRole('tab', { name: 'Map' }))
  assert.equal(screen.queryByLabelText(/Upload map image/), null)
})

test('ChapterDetail: the upload control is disabled and announces progress while uploading', async () => {
  setAnon(false)
  const puts = []
  let release
  const gate = new Promise((r) => { release = r })
  const base = mapTabFetch(puts)
  globalThis.fetch = async (url, init) => (String(url).endsWith('/map-image/upload-url') ? (await gate, base(url, init)) : base(url, init))
  globalThis.createImageBitmap = async () => ({ width: 10, height: 10, close() {} })
  try {
    render(<ChapterDetail campaignId="c1" chapter={chapter} onClose={() => {}} onOpenEncounter={() => {}} />)
    await screen.findByRole('tablist')
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
    const input = screen.getByLabelText(/Upload map image/)
    fireEvent.change(input, { target: { files: [new File(['x'], 'm.png', { type: 'image/png' })] } })
    await screen.findByText(/Uploading/)
    assert.equal(input.disabled, true)
    release()
    const replace = await screen.findByLabelText(/Replace map image/)
    assert.equal(replace.disabled, false)
    assert.equal(screen.queryByText(/Uploading/), null)
  } finally {
    delete globalThis.createImageBitmap
  }
})

// An edit made while the upload is in flight must survive the image save.
test('ChapterDetail: a party edit during an upload is not reverted by the image save', async () => {
  setAnon(false)
  const puts = []
  let release
  const gate = new Promise((r) => { release = r })
  const base = mapTabFetch(puts)
  globalThis.fetch = async (url, init) => (String(url).endsWith('/map-image/upload-url') ? (await gate, base(url, init)) : base(url, init))
  globalThis.createImageBitmap = async () => ({ width: 10, height: 10, close() {} })
  try {
    render(<ChapterDetail campaignId="c1" chapter={chapter} onClose={() => {}} onOpenEncounter={() => {}} />)
    await screen.findByRole('tablist')
    fireEvent.click(screen.getByRole('tab', { name: 'Map' }))
    fireEvent.change(screen.getByLabelText(/Upload map image/), { target: { files: [new File(['x'], 'm.png', { type: 'image/png' })] } })
    await screen.findByText(/Uploading/)
    fireEvent.click(screen.getByRole('tab', { name: 'Config' }))
    fireEvent.change(screen.getByLabelText('party level'), { target: { value: '7' } })
    release()
    await screen.findByRole('tab', { name: 'Map' })
    await new Promise((r) => setTimeout(r, 0))
    await store.chapters.flush('c1', 'ch1')
    const last = puts.at(-1)
    assert.equal(last.map_image?.key, 'maps/c1/ch1/new.png')
    assert.equal(last.party_level, 7)
  } finally {
    delete globalThis.createImageBitmap
  }
})

test('3qik: the chapter table shortens a minimum band to "Low+"', async () => {
  const content = [
    { id: 'm', type: 'monster', monster: { ref: { json: { stat_block: { creature_type: { level: 6 } } } }, count: 1 } },
    { id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Ice', hazard: { level: 5 } } }, count: 1 } },
  ]
  mountChapterDetail({ encounters: [{ id: 'e1', name: 'Den', chapter_id: 'ch1', content }] })
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
  assert.ok(await screen.findByText('Low+'))
  assert.ok(screen.getByText('Low or higher'))
})

test('0gok: the chapter table gives a haunt room its type and threat, an empty hazard or social room its type only', async () => {
  const content = [{ id: 'h', type: 'hazard', monster: { ref: { json: { name: 'Ice', hazard: { level: 5, complexity: 'Simple' } } }, count: 1 } }]
  const room = (id, room_type, c) => ({ id, name: id, chapter_id: 'ch1', room_type, content: c })
  mountChapterDetail({ encounters: [room('e1', 'haunt', content), room('e2', 'hazard', []), room('e3', 'social', content)] })
  await screen.findByRole('tablist')
  fireEvent.click(screen.getByRole('tab', { name: 'Summary' }))
  await screen.findByText('Haunt · Trivial')
  assert.deepEqual([...document.querySelectorAll('.rollup-table tbody tr')].map((r) => r.cells[1].textContent), ['Haunt · Trivial', 'Hazard', 'Social'])
})

// byy2: the map holds its layout back until it unmounts, so leaving the page must collect it.
test('ChapterDetail: a dragged room is saved when the tab is hidden or closed, once', async () => {
  const puts = []
  mountChapterDetail({ initialTab: 'map', encounters: [
    { id: 'a', chapter_id: 'ch1', name: 'A1', content: [], exits: [{ to_encounter_id: 'b' }] },
    { id: 'b', chapter_id: 'ch1', name: 'A2', content: [], exits: [] },
  ] })
  const get = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    if (init.method !== 'PUT') return get(url, init)
    puts.push(JSON.parse(init.body))
    return res(puts.at(-1))
  }
  await waitFor(() => assert.ok(document.querySelector('.react-flow__node')))
  await act(() => new Promise((r) => setTimeout(r, 50)))
  const mouse = (t, type, x) => fireEvent(t, new window.MouseEvent(type, { bubbles: true, clientX: x, clientY: x, button: 0, view: window }))
  await act(async () => {
    mouse(document.querySelector('.react-flow__node'), 'mousedown', 10)
    mouse(window, 'mousemove', 60)
    mouse(window, 'mousemove', 110)
    await new Promise((r) => setTimeout(r, 30)) // or React Flow's auto-pan loop outlives the mouseup
    mouse(window, 'mouseup', 110)
  })
  assert.equal(puts.length, 0)
  await act(() => saveAll())
  assert.equal(puts.length, 1)
  assert.ok(puts[0].map_positions.a)
  await act(() => saveAll())
  assert.equal(puts.length, 1) // nothing new since
})

test('ChapterDetail: deleting a chapter drops an edit that would not save; a refused delete keeps it', async (t) => {
  t.mock.method(console, 'error', () => {})
  t.mock.method(window, 'confirm', () => true)
  let deleteStatus = 500
  mountChapterDetail()
  const get = globalThis.fetch
  globalThis.fetch = async (url, init = {}) =>
    init.method === 'PUT' ? res({ error: 'x' }, 500) : init.method === 'DELETE' ? res(null, deleteStatus) : get(url, init)
  await screen.findByRole('tablist')
  fireEvent.change(screen.getByLabelText('chapter name'), { target: { value: 'Renamed' } })
  fireEvent.click(screen.getByRole('button', { name: /^Delete/ }))
  await screen.findByRole('alert')
  assert.equal(flushState(chKey('c1', 'ch1')), 'error')
  deleteStatus = 200
  fireEvent.click(screen.getByRole('button', { name: /^Delete/ }))
  await waitFor(() => assert.equal(flushState(chKey('c1', 'ch1')), 'saved'))
})

// g48j2: a refused save says why here, on every tab. The app's banner is for a GM who has left.
test('ChapterDetail: a refused save says why on the page, and only tells the app once the page is closed', async (t) => {
  t.mock.method(console, 'error', () => {})
  const told = [], why = 'That wasn’t saved: couldn\'t read the picture you added.'
  let status = 400
  mountChapterDetail({ onSaveError: (what) => told.push(what) })
  const get = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => (init.method === 'PUT' ? res(status === 200 ? { ...chapter, name: 'D' } : { error: "couldn't read the picture you added" }, status) : get(url, init))
  await screen.findByRole('tablist')
  const rename = async (value) => {
    fireEvent.change(screen.getByLabelText('chapter name'), { target: { value } })
    await act(() => saveAll())
  }
  await rename('B')
  for (const tab of ['Summary', 'Map', 'Config']) {
    fireEvent.click(screen.getByRole('tab', { name: tab }))
    assert.equal(screen.getByRole('alert').textContent, why)
  }
  assert.deepEqual(told, [])
  status = 500
  await rename('C')
  assert.deepEqual(told, ['chapter “C”'], 'a save that failed some other way still raises the banner')
  status = 200
  await rename('D')
  assert.equal(screen.queryByRole('alert'), null, 'gone with the next save')
  status = 400
  fireEvent.change(screen.getByLabelText('chapter name'), { target: { value: 'E' } })
  cleanup()
  await waitFor(() => assert.deepEqual(told, ['chapter “C”', 'chapter “E”']))
})
