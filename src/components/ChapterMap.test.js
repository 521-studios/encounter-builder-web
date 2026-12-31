import { test, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import ChapterMap, { imageTransform, longPress, LONG_PRESS_MS, captionSpots, stackSpot, roomCode, markerText, clearZooms, roomSays, namePlace } from './ChapterMap.jsx'

afterEach(() => cleanup())

// A1→A2→A3→A1→A4, all one-directional (4 one-way passages); A4 is a dead-end spur.
const chapter = [
  { id: 1, name: 'A1', room_type: 'combat', exits: [{ to_encounter_id: '2', label: 'door' }, { to_encounter_id: '4' }] },
  { id: 2, name: 'A2', room_type: 'hazard', exits: [{ to_encounter_id: '3' }] },
  { id: 3, name: 'A3', room_type: 'knowledge', exits: [{ to_encounter_id: '1' }] },
  { id: 4, name: 'A4', room_type: 'empty', exits: [] },
]

// The map is now a React Flow canvas: node/edge layout needs real DOM dimensions
// (absent in jsdom), so the graph structure itself is covered by chapterGraph.test.js.
// Here we assert the component's own chrome: the connectivity stats, the collapse
// toggle, the canvas + legend presence, and the empty state.

test('ChapterMap: the title reports rooms / passages / exits / loops from the graph', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} />)
  assert.match(screen.getByText(/Map —/).textContent, /4 rooms · 4 passages · 0 exits · 1 loop/)
})

test('ChapterMap: renders the canvas + one-way/two-way legend when rooms are linked', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} />)
  assert.ok(screen.getByTestId('map-canvas'))
  // The legend spells out one-way vs two-way and secret doors.
  const legend = screen.getByText(/one-way/).textContent
  for (const w of ['two-way', 'secret', 'stairs', 'teleport']) assert.match(legend, new RegExp(w))
})

test('ChapterMap: the title collapses and expands the canvas', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} />)
  const toggle = screen.getByRole('button', { name: /Map —/ })
  assert.equal(toggle.getAttribute('aria-expanded'), 'true')
  assert.ok(screen.getByTestId('map-canvas'))
  fireEvent.click(toggle)
  assert.equal(toggle.getAttribute('aria-expanded'), 'false')
  assert.equal(screen.queryByTestId('map-canvas'), null) // canvas hidden when collapsed
})

test('ChapterMap: no linked exits shows a hint, not an empty canvas', () => {
  render(<ChapterMap encounters={[{ id: 1, name: 'Lone', exits: [] }]} onOpenEncounter={() => {}} />)
  assert.equal(screen.queryByTestId('map-canvas'), null)
  assert.match(screen.getByText(/No exits on these rooms/).textContent, /add Exits/)
})

test('ChapterMap: an empty chapter (no rooms) shows the no-encounters hint', () => {
  render(<ChapterMap encounters={[]} onOpenEncounter={() => {}} />)
  assert.equal(screen.queryByTestId('map-canvas'), null)
  assert.match(screen.getByText(/No encounters in this chapter/).textContent, /No encounters/)
})

// nc359: React Flow deletes the selected node on Backspace unless told not to.
test('ChapterMap: Backspace leaves the selected room on the map', async () => {
  const { container } = render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} />)
  const rooms = () => container.querySelectorAll('.react-flow__node-room').length
  assert.equal(rooms(), 4)
  fireEvent.keyDown(container.querySelector('.react-flow__node-room'), { key: 'Enter', code: 'Enter' })
  fireEvent.keyUp(container.querySelector('.react-flow__node-room'), { key: 'Enter', code: 'Enter' })
  await waitFor(() => assert.ok(container.querySelector('.react-flow__node-room.selected')))
  fireEvent.keyDown(document.body, { key: 'Backspace', code: 'Backspace' })
  await new Promise((done) => setTimeout(done, 50))
  assert.equal(rooms(), 4)
})

// muz0.2: the chapter's battle-map image renders behind the graph, with a toggle.
const mapImage = { url: 'https://example.test/maps/a.png', width: 800, height: 600 }

test('ChapterMap: no map image → no image toggle', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} />)
  assert.equal(screen.queryByRole('button', { name: /map image/ }), null)
})

test('ChapterMap: a map image renders behind the graph (even with no exits) and the toggle hides/shows it', () => {
  render(<ChapterMap encounters={[{ id: 1, name: 'Lone', exits: [] }]} onOpenEncounter={() => {}} mapImage={mapImage} />)
  assert.ok(screen.getByTestId('map-canvas'))
  const img = screen.getByAltText('Chapter map')
  assert.equal(img.getAttribute('src'), mapImage.url)
  assert.equal(img.getAttribute('width'), '800')
  assert.equal(img.getAttribute('height'), '600')
  fireEvent.click(screen.getByRole('button', { name: 'Hide map image' }))
  assert.equal(screen.queryByAltText('Chapter map'), null)
  fireEvent.click(screen.getByRole('button', { name: 'Show map image' }))
  assert.ok(screen.getByAltText('Chapter map'))
})

// muz0.3: rotate/scale.
test('imageTransform: defaults, quarter-turn snapping, and scale clamping', () => {
  assert.deepEqual(imageTransform({}), { rotation: 0, scale: 1 })
  assert.deepEqual(imageTransform(null), { rotation: 0, scale: 1 })
  assert.deepEqual(imageTransform({ rotation: 450, scale: 9 }), { rotation: 90, scale: 4 })
  assert.deepEqual(imageTransform({ rotation: -90, scale: 0.01 }), { rotation: 270, scale: 0.1 })
  assert.deepEqual(imageTransform({ rotation: 'x', scale: -1 }), { rotation: 0, scale: 1 })
})

test('ChapterMap: rotate steps a quarter-turn and the scale slider reports the new scale', () => {
  const changes = []
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} mapImage={{ ...mapImage, rotation: 270 }} onMapImageChange={(m) => changes.push(m)} />)
  fireEvent.click(screen.getByRole('button', { name: /Rotate 90° \(270°\)/ }))
  assert.equal(changes[0].rotation, 0) // 270 → 0 wraps
  fireEvent.change(screen.getByLabelText('map image scale'), { target: { value: '150' } })
  assert.equal(changes[1].scale, 1.5)
  assert.equal(changes[1].url, mapImage.url) // the rest of map_image rides along
})

test('ChapterMap: no onMapImageChange → toggle only, no rotate/scale controls', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} mapImage={mapImage} />)
  assert.ok(screen.getByRole('button', { name: 'Hide map image' }))
  assert.equal(screen.queryByRole('button', { name: /Rotate/ }), null)
})

test('ChapterMap: scale resizes the image and rotation spins it', () => {
  render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} mapImage={{ ...mapImage, rotation: 90, scale: 0.5 }} />)
  const img = screen.getByAltText('Chapter map')
  assert.equal(img.getAttribute('width'), '400')
  assert.equal(img.getAttribute('height'), '300')
  assert.equal(img.style.transform, 'rotate(90deg)')
})

test('longPress: a held touch fires once with its point; mouse, early lift, or a drag do not (xc9v)', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const ref = { current: null }
    const fired = []
    const lp = longPress(ref, (pt) => fired.push(pt))
    const touch = (x, y) => ({ pointerType: 'touch', clientX: x, clientY: y })

    lp.onPointerDown(touch(10, 20))
    lp.onPointerMove(touch(13, 22)) // finger jitter stays a press
    mock.timers.tick(LONG_PRESS_MS)
    assert.deepEqual(fired, [{ clientX: 10, clientY: 20 }])
    lp.onPointerUp()
    mock.timers.tick(LONG_PRESS_MS)
    assert.equal(fired.length, 1) // once per press

    lp.onPointerDown({ ...touch(0, 0), pointerType: 'mouse' }) // mouse keeps double-click
    mock.timers.tick(LONG_PRESS_MS)
    lp.onPointerDown(touch(0, 0))
    lp.onPointerUp() // a tap
    mock.timers.tick(LONG_PRESS_MS)
    lp.onPointerDown(touch(0, 0))
    lp.onPointerMove(touch(30, 0)) // a drag
    mock.timers.tick(LONG_PRESS_MS)
    assert.equal(fired.length, 1)

    // A re-render mid-press makes new handlers on the same ref; lifting still cancels.
    longPress(ref, (pt) => fired.push(pt)).onPointerDown(touch(0, 0))
    longPress(ref, (pt) => fired.push(pt)).onPointerUp()
    mock.timers.tick(LONG_PRESS_MS)
    assert.equal(fired.length, 1)
  } finally {
    mock.timers.reset()
  }
})

// quss: side captions start clear of their own card, and a short edge puts them on
// one mid-line label instead of on top of each other.
test('captionSpots keeps captions off their cards and apart on a short edge', () => {
  const r = { x: 1, y: 0 }
  const long = captionSpots({ x: 0, y: 0 }, { x: 400, y: 0 }, r, r, 'stuck · Athletics DC 15', 'stuck', true)
  assert.ok(long.s.x > 0 && long.s.d.x > 0 && long.s.d.y === 0) // hangs right of the source card
  assert.ok(long.t.x < 400 && long.t.d.x < 0 && long.t.d.y === 0) // hangs left of the target card
  const short = captionSpots({ x: 0, y: 0 }, { x: 60, y: 0 }, r, r, 'stuck · Athletics DC 15', 'stuck', true)
  assert.equal(short.stacked, true) // drawn as one mid-line label, a line per room
  assert.equal(long.stacked, false)
  const bent = captionSpots({ x: 0, y: 0 }, { x: 60, y: 0 }, r, r, 'stuck · Athletics DC 15', 'stuck', false)
  assert.equal(bent.stacked, false) // a bent passage's captions are on different segments
  const one = captionSpots({ x: 0, y: 0 }, { x: 60, y: 0 }, r, r, '', 'stuck', true)
  assert.equal(one.stacked, false) // one caption never needs to share
})

test('roomCode takes the map code from a room name', () => {
  assert.equal(roomCode('A3 Closet'), 'A3')
  assert.equal(roomCode('B12a Shrine'), 'B12a')
  assert.equal(roomCode('Throne Room'), 'Throne Room')
  assert.equal(roomCode(undefined), '')
})

// quss: a stacked label sits mid-line when it fits the gap; when it doesn't, it goes
// past the cards' sides with a leader back to the line's middle.
test('stackSpot puts a too-wide stacked label off the line with a leader', () => {
  const r = { x: 1, y: 0 }
  const card = { hw: 66, hh: 23 }
  const at = (x, y) => ({ x, y, ...card })
  const lines = ['A3 · stuck · Athletics DC 15', 'A4 · stuck']
  const fits = stackSpot({ x: 0, y: 0 }, { x: 400, y: 0 }, r, lines, at(-66, 0), at(466, 0))
  assert.deepEqual([fits.x, fits.y, fits.leader], [200, 0, null])
  const narrow = stackSpot({ x: 0, y: 0 }, { x: 45, y: 0 }, r, lines, at(-66, 0), at(111, 0))
  assert.ok(narrow.y > card.hh && narrow.d.y > 0) // below the cards, growing away from them
  assert.deepEqual(narrow.leader, { from: { x: 22.5, y: 0 }, to: { x: narrow.x, y: narrow.y } })
})

// 33kj: a stacked label that clears both cards but covers nearly the whole line (and
// a one-way arrowhead) goes off the line too, so the GM can see the passage's way.
test('stackSpot moves a label off the line when too little of the line shows', () => {
  const card = { hw: 66, hh: 23 }
  const lines = ['A6 · one-way', 'A5 · locked · Thievery DC 20']
  const d = { x: 0.6, y: 0.8 } // a steep diagonal
  const sb = { x: 0, y: 0 }
  const tb = { x: 30, y: 40 } // 50px of line, nearly all under a 28px-tall label
  const far = [{ x: -1000, y: -1000, ...card }, { x: 1000, y: 1000, ...card }] // cards never in the way: only the line decides
  const spot = stackSpot(sb, tb, d, lines, ...far)
  assert.ok(spot.leader) // off the line, with a leader
  const long = stackSpot(sb, { x: 300, y: 400 }, d, lines, ...far)
  assert.equal(long.leader, null) // plenty of line shows: stays on it
})

const fire = (el, type, init = {}, more = {}) => fireEvent(el, Object.assign(new window.MouseEvent(type, { bubbles: true, ...init }), more))

test('l7q7: over a map image rooms are markers with their code and state; without it, cards', () => {
  const rooms = [
    { id: 1, name: 'I1. Guarded Infirmary', room_type: 'combat', status: 'executing', exits: [{ to_encounter_id: '2' }] },
    { id: 2, name: 'Throne', room_type: 'social', exits: [] },
  ]
  const { container } = render(<ChapterMap encounters={rooms} onOpenEncounter={() => {}} mapImage={mapImage} />)
  const labels = () => [...container.querySelectorAll('.react-flow__node-room')].map((e) => e.getAttribute('aria-label'))
  assert.deepEqual(labels(), ['I1. Guarded Infirmary · Combat · Executing · dead-end', 'Throne · Social · dead-end'])
  assert.deepEqual([...container.querySelectorAll('.map-marker-state')].map((e) => e.textContent), ['▶\uFE0E'])
  fireEvent.mouseEnter(container.querySelectorAll('.react-flow__node-room')[1])
  assert.equal(container.querySelector('.map-marker-name').textContent, 'Throne · Social · dead-end')
  fireEvent.click(screen.getByRole('button', { name: 'Hide map image' }))
  assert.equal(container.querySelector('.map-marker, .map-marker-name'), null)
  assert.equal(container.querySelectorAll('.map-room:not(.map-room--unseen)').length, 2)
})

test('l7q7: on touch the first tap on a marker names it and the second opens it; a mouse or Enter opens at once', async () => {
  const opened = []
  const { container } = render(<ChapterMap encounters={chapter} onOpenEncounter={(id) => opened.push(id)} mapImage={mapImage} />)
  const marker = (i) => container.querySelectorAll('.map-marker')[i]
  fire(marker(0), 'click', {}, { pointerType: 'touch' })
  await waitFor(() => assert.match(container.querySelector('.map-marker-name').textContent, /^A1 /))
  assert.deepEqual(opened, [])
  fireEvent.click(container.querySelector('.react-flow__node-mapImage')) // the picture puts the name away
  await waitFor(() => assert.equal(container.querySelector('.map-marker-name'), null))
  fire(marker(0), 'click', {}, { pointerType: 'touch' })
  await waitFor(() => assert.ok(container.querySelector('.map-marker-name')))
  assert.deepEqual(opened, [])
  fire(marker(0), 'click', {}, { pointerType: 'touch' })
  fire(marker(1), 'click', {}, { pointerType: 'mouse' })
  fireEvent.keyDown(container.querySelectorAll('.react-flow__node-room')[2], { key: 'Enter', code: 'Enter' })
  assert.deepEqual(opened, ['1', '2', '3'])
})

test('l7q7: a room is a dot only in a crowd, and never while it is being run', () => {
  const rooms = [1, 2, 3].map((id) => ({ id, name: `A${id}`, status: id === 2 ? 'executing' : 'prepared', exits: [] }))
  const positions = { 1: { x: 0, y: 0 }, 2: { x: 5, y: 0 }, 3: { x: 900, y: 900 } }
  const { container } = render(<ChapterMap encounters={rooms} onOpenEncounter={() => {}} positions={positions} mapImage={mapImage} />)
  assert.deepEqual([...container.querySelectorAll('.map-marker')].map((e) => e.classList.contains('map-marker--dot')), [true, false, false])
})

test('l7q7: markerText is a short code, else the name', () => {
  assert.deepEqual(['I23. Hall', 'A3 Closet', 'Throne Room', 'Area-51-Annex north', ''].map(markerText), ['I23', 'A3', 'Throne Room', 'Area-51-Annex north', ''])
})

test('l7q7: clearZooms: the zoom where neighbours touch, and where they clear by 4px', () => {
  const at = (id, x, y, status) => ({ id, position: { x, y }, data: { name: id, status } })
  const z = clearZooms([at('A1', 0, 0), at('A2', 35, 0), at('A3', 0, 290)])
  assert.deepEqual([z.A1.touch, z.A2.touch, z.A3.touch], [1, 1, 0.1])
  assert.equal(z.A1.clear, 39 / 35)
  assert.ok(clearZooms([at('Room 12', 0, 0, 'complete'), at('A2', 35, 0)]).A2.touch > 1) // wider with its state
  assert.deepEqual(clearZooms([at('A1', 5, 5)]), { A1: { touch: 0, clear: 0 } })
  assert.ok(Number.isFinite(clearZooms([at('A1', 0, 0), at('A2', 0, 0)]).A1.touch)) // on the same spot
})

test('l7q7: the name stays inside the map at its edges', () => {
  const left = (x, w) => { const p = namePlace(x, 300, 340), pct = Number(p.transform.match(/-?([\d.]+)%/)[1]); return p.left - (pct / 100) * w }
  for (const w of [60, 224]) for (const x of [0, 10, 119, 170, 330, 340]) assert.ok(left(x, w) >= 0 && left(x, w) + w <= 340.001, `x ${x}, ${w} wide`)
  assert.match(namePlace(170, 30, 340).transform, /, 0%\)$/) // below its marker near the top
  assert.match(namePlace(170, 300, 340).transform, /, -100%\)$/)
})

test('l7q7: roomSays names the state, except prepared', () => {
  assert.equal(roomSays({ name: 'A1', roomType: 'combat', status: 'released' }), 'A1 · Combat · Released')
  assert.equal(roomSays({ name: 'A1', roomType: 'combat', status: 'prepared', dead: true }), 'A1 · Combat · dead-end')
})

test('l7q7: a tap beside the markers names the nearest room, though the browser hovers the one touched', async () => {
  const opened = []
  const rooms = [{ id: 1, name: 'A1', exits: [] }, { id: 2, name: 'A2', exits: [] }]
  const { container } = render(<ChapterMap encounters={rooms} onOpenEncounter={(id) => opened.push(id)} positions={{ 1: { x: 0, y: 0 }, 2: { x: 40, y: 0 } }} mapImage={mapImage} />)
  const node = container.querySelectorAll('.react-flow__node-room')[0]
  await new Promise((done) => setTimeout(done, 50)) // React Flow starts
  fireEvent.mouseEnter(node)
  fire(node.querySelector('.map-marker'), 'click', { clientX: 1000, clientY: 0 }, { pointerType: 'touch' })
  await waitFor(() => assert.match(container.querySelector('.map-marker-name').textContent, /^A2 /))
  fireEvent.click(container.querySelector('.map-marker-name'))
  assert.deepEqual(opened, ['2'])
})

test('l7q7: a room moved with the arrow keys is saved on leaving the map', async () => {
  const saves = []
  const { container, unmount } = render(<ChapterMap encounters={chapter} onOpenEncounter={() => {}} onPositionsChange={(x) => saves.push(x)} />)
  const room = container.querySelector('.react-flow__node-room')
  fireEvent.keyDown(room, { key: ' ', code: 'Space' })
  await waitFor(() => assert.ok(container.querySelector('.react-flow__node-room.selected')))
  fireEvent.keyDown(room, { key: 'ArrowRight', code: 'ArrowRight' })
  await new Promise((done) => setTimeout(done, 30))
  unmount()
  assert.equal(saves.length, 1)
})
