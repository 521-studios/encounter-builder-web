import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildChapterGraph, layerLayout, connectedComponents, shelfPack, pairKey, boundaryPoint, sideText, edgeStroke, midPoint, seedPositions, storedWaypoints, insertWaypoint, withBends, reseedBends, reseedNodes, layoutSnapshot } from './chapterGraph.js'

test('reseedBends: saved layout until edited; after an edit a removed bend stays removed', () => {
  const saved = { 'p:1|2': [{ x: 1, y: 1 }], 'p:2|3': [{ x: 2, y: 2 }] }
  const local = { 'p:2|3': [{ x: 9, y: 9 }], 'p:gone|4': [{ x: 3, y: 3 }] } // p:1|2's bend removed this session
  const ids = ['p:1|2', 'p:2|3']
  assert.deepEqual(reseedBends(false, {}, saved, ids), saved)
  assert.deepEqual(reseedBends(true, local, saved, ids), { 'p:2|3': [{ x: 9, y: 9 }] })
})

test('withBends: replaces one edge, drops it when emptied, never mutates the input', () => {
  const w = { 'p:1|2': [{ x: 1, y: 1 }], 'p:2|3': [{ x: 2, y: 2 }] }
  const moved = withBends(w, 'p:1|2', [{ x: 5, y: 5 }])
  assert.deepEqual(moved, { 'p:1|2': [{ x: 5, y: 5 }], 'p:2|3': [{ x: 2, y: 2 }] })
  assert.deepEqual(withBends(w, 'p:2|3', []), { 'p:1|2': [{ x: 1, y: 1 }] })
  assert.deepEqual(w, { 'p:1|2': [{ x: 1, y: 1 }], 'p:2|3': [{ x: 2, y: 2 }] })
})

test('storedWaypoints: picks live edges, drops malformed points + empty/gone entries', () => {
  const stored = {
    1: { x: 5, y: 5 }, // a node position, not an edge
    'p:1|2': [{ x: 1, y: 2 }, { x: 'bad' }, null, { x: 3, y: 4 }],
    'p:2|3': [{ x: 'bad' }],
    'xe:1:0': { x: 1, y: 1 }, // not an array
    'p:gone|9': [{ x: 1, y: 1 }],
  }
  assert.deepEqual(storedWaypoints(stored, ['p:1|2', 'p:2|3', 'xe:1:0']), { 'p:1|2': [{ x: 1, y: 2 }, { x: 3, y: 4 }] })
  assert.deepEqual(storedWaypoints(undefined, ['p:1|2']), {})
})

test('insertWaypoint: lands on the segment it sits on, in route order', () => {
  const from = { x: 0, y: 0 }
  const to = { x: 100, y: 0 }
  assert.deepEqual(insertWaypoint(from, [], to, { x: 50, y: 10 }), [{ x: 50, y: 10 }])
  // Route 0 → (30,40) → (70,40) → 100: a point near the middle segment goes between them.
  const wps = [{ x: 30, y: 40 }, { x: 70, y: 40 }]
  assert.deepEqual(insertWaypoint(from, wps, to, { x: 50, y: 42 }), [wps[0], { x: 50, y: 42 }, wps[1]])
  assert.deepEqual(insertWaypoint(from, wps, to, { x: 10, y: 15 }), [{ x: 10, y: 15 }, ...wps])
  assert.deepEqual(insertWaypoint(from, wps, to, { x: 90, y: 15 }), [...wps, { x: 90, y: 15 }])
})

test('layoutSnapshot: node positions + bends, rounded; empty bend lists omitted', () => {
  const nodes = [{ id: '1', position: { x: 1.4, y: 2.6 } }, { id: 'exit:1:0', position: { x: 0, y: 0 } }]
  assert.deepEqual(layoutSnapshot(nodes, { 'p:1|2': [{ x: 9.5, y: 0.2 }], 'p:2|3': [] }), {
    1: { x: 1, y: 3 },
    'exit:1:0': { x: 0, y: 0 },
    'p:1|2': [{ x: 10, y: 0 }],
  })
})

// A1→A2→A3→A1→A4 (all one-directional). One exit is external (no target) and one is
// dangling (target not in the chapter) — both become boundary exit ports, not passages.
const chapter = [
  { id: 1, name: 'A1', room_type: 'combat', exits: [{ to_encounter_id: '2', label: 'door' }, { to_encounter_id: '4' }, { label: 'Exterior' }] },
  { id: 2, name: 'A2', room_type: 'hazard', exits: [{ to_encounter_id: '3' }] },
  { id: 3, name: 'A3', room_type: 'combat', exits: [{ to_encounter_id: '1' }, { to_encounter_id: '999' }] }, // 999 dangling
  { id: 4, name: 'A4', room_type: 'knowledge', exits: [] },
]
// Undirected passage between the current source/target of a passage `p`.
const passageBetween = (g, a, b) => g.passages.find((p) => pairKey(p.source, p.target) === pairKey(a, b))

test('buildChapterGraph: rooms + intra passages; external/dangling exits become boundary ports', () => {
  const g = buildChapterGraph(chapter)
  assert.equal(g.nodes.length, 4)
  assert.equal(g.passages.length, 4) // 1-2, 1-4, 2-3, 3-1
  const p12 = passageBetween(g, '1', '2')
  assert.equal(p12.source, '1') // authored direction
  assert.equal(p12.sourceLabel, 'door')
  // The "Exterior" (no target) + the dangling 999 → 2 boundary exit ports, not passages.
  assert.equal(g.exitPorts.length, 2)
  assert.equal(g.exitEdges.length, 2)
  assert.ok(!g.passages.some((p) => p.source === '999' || p.target === '999'))
  assert.equal(g.stats.exits, 2)
  assert.equal(g.nodes.find((n) => n.id === '2').roomType, 'hazard')
})

test('buildChapterGraph: loop count = cyclomatic number (independent cycles), no highlighting', () => {
  // 1-2-3-1 is a cycle; 1-4 is a spur. 4 passages − 4 rooms + 1 component = 1 loop.
  assert.equal(buildChapterGraph(chapter).stats.loops, 1)
  // A pure tree (R→L1, R→L2) has zero loops.
  const tree = buildChapterGraph([
    { id: 1, name: 'R', exits: [{ to_encounter_id: '2' }, { to_encounter_id: '3' }] },
    { id: 2, name: 'L1', exits: [] },
    { id: 3, name: 'L2', exits: [] },
  ])
  assert.equal(tree.stats.loops, 0)
  // Two disjoint triangles → 2 independent loops (6 passages − 6 rooms + 2 components);
  // verifies the count exceeds 1 and keeps disjoint components separate in union-find.
  const twoLoops = buildChapterGraph([
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2' }] },
    { id: 2, name: 'B', exits: [{ to_encounter_id: '3' }] },
    { id: 3, name: 'C', exits: [{ to_encounter_id: '1' }] },
    { id: 4, name: 'D', exits: [{ to_encounter_id: '5' }] },
    { id: 5, name: 'E', exits: [{ to_encounter_id: '6' }] },
    { id: 6, name: 'F', exits: [{ to_encounter_id: '4' }] },
  ])
  assert.equal(twoLoops.stats.loops, 2)
})

test('buildChapterGraph: dead-ends are rooms with ≤1 connected room', () => {
  const g = buildChapterGraph(chapter)
  assert.ok(g.deadEnds.has('4')) // spur off A1 (boundary exits don't count)
  assert.ok(!g.deadEnds.has('1')) // A1 connects to 3 rooms
  assert.ok(!g.deadEnds.has('2'))
})

test('buildChapterGraph: one-way vs two-way passages (driven by reciprocity)', () => {
  // A→B one-way (only A links it); B↔C two-way (both link it).
  const g = buildChapterGraph([
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2', label: 'drop' }] },
    { id: 2, name: 'B', exits: [{ to_encounter_id: '3', label: 'arch' }] },
    { id: 3, name: 'C', exits: [{ to_encounter_id: '2', label: 'arch' }] },
  ])
  const ab = passageBetween(g, '1', '2')
  assert.equal(ab.twoWay, false)
  assert.equal(ab.source, '1') // arrow points the authored way, A→B
  assert.equal(ab.target, '2')
  assert.equal(ab.sourceLabel, 'drop')
  assert.equal(ab.targetLabel, '') // no reverse exit → no label at the B end

  const bc = passageBetween(g, '2', '3')
  assert.equal(bc.twoWay, true) // both 2→3 and 3→2 authored
  // each direction keeps its own label near its own end (so they don't overlap)
  assert.equal(bc.sourceLabel, 'arch')
  assert.equal(bc.targetLabel, 'arch')
})

test('buildChapterGraph: reciprocal doors collapse to one two-way passage; corridor has dead-ends', () => {
  const corridor = [
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2' }] },
    { id: 2, name: 'B', exits: [{ to_encounter_id: '1' }, { to_encounter_id: '3' }] },
    { id: 3, name: 'C', exits: [{ to_encounter_id: '2' }] },
  ]
  const g = buildChapterGraph(corridor)
  assert.equal(g.passages.length, 2) // A-B, B-C — one passage per door, not 4 records
  assert.ok(g.passages.every((p) => p.twoWay))
  assert.equal(g.stats.connections, 2)
  assert.deepEqual([...g.deadEnds].sort(), ['1', '3']) // A and C
})

test('buildChapterGraph: a self-exit is dropped; a blank exit becomes a boundary port', () => {
  const g = buildChapterGraph([{ id: 1, name: 'A', exits: [{ to_encounter_id: '1' }, {}] }]) // self-ref + blank
  assert.equal(g.passages.length, 0) // the self-reference makes no passage
  assert.equal(g.exitPorts.length, 1) // the blank "— External —" placeholder shows as a port
  assert.equal(g.exitPorts[0].name, 'Exit') // unlabeled → falls back to "Exit"
})

test('seedPositions: a saved position wins; a room added since the save auto-places from the layout', () => {
  const rooms = [{ id: '1' }, { id: '2' }, { id: '3' }]
  const stored = { 1: { x: 100, y: 200 }, 9: { x: 7, y: 7 } } // 1 hand-placed; 9 is a since-removed room (ignored)
  const layout = { 1: { x: 5, y: 5 }, 2: { x: 10, y: 20 }, 3: { x: 30, y: 40 } }
  assert.deepEqual(seedPositions(rooms, stored, layout), {
    1: { x: 100, y: 200 }, // stored wins
    2: { x: 10, y: 20 }, // new room → force layout
    3: { x: 30, y: 40 },
  })
})

test('seedPositions: unplaced exits fan out beside their placed room, clear of other nodes', () => {
  const enc = [
    { id: 1, exits: [{ label: 'Outside' }, { label: 'Stairs up' }, { label: 'Stairs down' }, { to_encounter_id: 2 }] },
    { id: 2, exits: [{ label: 'Out' }] },
  ]
  const { nodes, exitPorts, layout } = buildChapterGraph(enc)
  const stored = { 1: { x: 3000, y: 2000 }, 2: { x: 3180, y: 2000 }, 'exit:2:0': { x: 7, y: 7 } }
  const pos = seedPositions([...nodes, ...exitPorts], stored, layout)
  assert.deepEqual(pos['exit:2:0'], { x: 7, y: 7 })
  const c = (id) => ({ x: pos[id].x + 18, y: pos[id].y + 18 })
  const ports = ['exit:1:0', 'exit:1:1', 'exit:1:2'].map(c)
  for (const p of ports) {
    const [dx, dy] = [Math.abs(p.x - 3066), Math.abs(p.y - 2023)]
    assert.ok(dx <= 121 && dy <= 81, 'beside its room')
    assert.ok(dx >= 84 || dy >= 41, 'not on its room')
    assert.ok(Math.abs(p.x - 3246) >= 84 || Math.abs(p.y - 2023) >= 41, 'not on the next room')
  }
  for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) assert.ok(Math.hypot(ports[p].x - ports[q].x, ports[p].y - ports[q].y) >= 36, 'not on each other')
})

test('seedPositions: an unplaced exit keeps clear of a circle the GM placed by the same room', () => {
  const { nodes, exitPorts, layout } = buildChapterGraph([{ id: 1, exits: [{ label: 'Out' }, { label: 'New' }] }])
  const all = [...nodes, ...exitPorts]
  const room = { 1: { x: 3000, y: 2000 } }
  const favourite = seedPositions(all, room, layout)['exit:1:0']
  const pos = seedPositions(all, { ...room, 'exit:1:0': favourite }, layout)
  assert.ok(Math.hypot(pos['exit:1:1'].x - favourite.x, pos['exit:1:1'].y - favourite.y) >= 36)
})

test('sideText: words in a fixed order, secret · kind · label · skill check', () => {
  assert.equal(sideText(true, 'hidden panel', 'Perception', 18), 'secret · hidden panel · Perception DC 18')
  assert.equal(sideText(true, '', 'Thievery', 20, 'locked'), 'secret · locked · Thievery DC 20')
  assert.equal(sideText(false, 'down to level 2', '', 0, 'stairs'), 'stairs · down to level 2')
  assert.equal(sideText(false, '', '', 0, 'one_way'), 'one-way')
  assert.equal(sideText(false, 'arch', '', 0, ''), 'arch') // open way adds no word
  assert.equal(sideText(false, 'north door', '', 0), 'north door') // label only
  assert.equal(sideText(false, '', 'Athletics', 15), 'Athletics DC 15') // check, no label
  assert.equal(sideText(false, '', '', 15), 'DC 15') // DC without a skill
  assert.equal(sideText(true, '', '', 0), 'secret') // secret with nothing else
  assert.equal(sideText(false, '', '', 0), '') // nothing → no caption
})

test('boundaryPoint: crosses the box edge nearest the incoming direction; centre on coincidence', () => {
  // Horizontal approach → crosses the vertical (hw) edge.
  assert.deepEqual(boundaryPoint({ x: 0, y: 50 }, { x: 100, y: 50, hw: 10, hh: 20 }), { x: 90, y: 50 })
  // Vertical approach → crosses the horizontal (hh) edge.
  assert.deepEqual(boundaryPoint({ x: 50, y: 0 }, { x: 50, y: 100, hw: 40, hh: 10 }), { x: 50, y: 90 })
  // 45° into a square → the corner (both scales equal).
  assert.deepEqual(boundaryPoint({ x: 0, y: 0 }, { x: 100, y: 100, hw: 10, hh: 10 }), { x: 90, y: 90 })
  // `from` at the centre → the centre (no direction).
  assert.deepEqual(boundaryPoint({ x: 50, y: 50 }, { x: 50, y: 50, hw: 10, hh: 10 }), { x: 50, y: 50 })
})

test('buildChapterGraph: a duplicate exit does not invent a second passage', () => {
  const dup = [
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2' }, { to_encounter_id: '2' }] }, // A→B twice
    { id: 2, name: 'B', exits: [] },
  ]
  const g = buildChapterGraph(dup)
  assert.equal(g.passages.length, 1)
  assert.equal(g.stats.connections, 1)
})

test('buildChapterGraph: a per-direction secret flag rides on the passage', () => {
  // Secret from the hallway (1) but obvious from the room (2).
  const g = buildChapterGraph([
    { id: 1, name: 'Hall', exits: [{ to_encounter_id: '2', secret: true }] },
    { id: 2, name: 'Room', exits: [{ to_encounter_id: '1' }] },
  ])
  const p = passageBetween(g, '1', '2')
  assert.equal(p.twoWay, true)
  const hallSide = p.source === '1' ? p.sourceSecret : p.targetSecret
  const roomSide = p.source === '1' ? p.targetSecret : p.sourceSecret
  assert.equal(hallSide, true) // secret from the hallway
  assert.equal(roomSide, false) // obvious from the room
})

test('buildChapterGraph: a per-direction skill check rides on the passage + exit port', () => {
  // A one-way climb A→B (Athletics DC 15) and a boundary exit needing Perception DC 12.
  const g = buildChapterGraph([
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2', skill: 'Athletics', dc: 15 }, { label: 'crevice', skill: 'Perception', dc: 12 }] },
    { id: 2, name: 'B', exits: [] },
  ])
  const p = passageBetween(g, '1', '2')
  assert.equal(p.source, '1') // one-way A→B
  assert.equal(p.sourceSkill, 'Athletics')
  assert.equal(p.sourceDC, 15)
  assert.equal(p.targetSkill, '') // no reverse exit → no check at the B end
  // the boundary exit carries its own check on its edge
  assert.equal(g.exitEdges.length, 1)
  assert.equal(g.exitEdges[0].skill, 'Perception')
  assert.equal(g.exitEdges[0].dc, 12)
})

test('layerLayout: every node gets a position, laid out in BFS columns', () => {
  const g = buildChapterGraph(chapter)
  const edges = g.passages.map((p) => ({ from: p.source, to: p.target }))
  const pos = layerLayout(g.nodes, edges)
  for (const n of g.nodes) assert.ok(pos[n.id], `no position for ${n.id}`)
  assert.ok(new Set(Object.values(pos).map((p) => p.x)).size >= 1)
})

test('forceLayout (the map layout): finite, BOUNDED positions + deterministic across runs', () => {
  const g1 = buildChapterGraph(chapter)
  // The layout now covers rooms + exit ports; bound loosely off the total placed count.
  const bound = Object.keys(g1.layout).length * (190 + 132) + 500
  for (const id of Object.keys(g1.layout)) {
    const p = g1.layout[id]
    assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), `bad position for ${id}`)
    assert.ok(p.x >= 0 && p.y >= 0 && p.x <= bound && p.y <= bound, `unbounded position for ${id}: ${JSON.stringify(p)}`)
  }
  // No RNG → identical layout for identical input, so the map doesn't jitter on re-render.
  assert.deepEqual(buildChapterGraph(chapter).layout, g1.layout)
})

test('forceLayout: a single node lays out at the origin margin', () => {
  const g = buildChapterGraph([{ id: 1, name: 'Solo', exits: [] }])
  assert.deepEqual(g.layout['1'], { x: 24, y: 24 })
})

test('connectedComponents: splits a disjoint graph into first-seen-order components', () => {
  const g = buildChapterGraph(disjoint)
  const edges = g.passages.map((p) => ({ from: p.source, to: p.target }))
  const comps = connectedComponents(g.nodes, edges).map((c) => c.map((n) => n.id))
  assert.equal(comps.length, 3)
  assert.deepEqual(comps.map((c) => [...c].sort()), [['1', '2'], ['3', '4'], ['5']])
})

test('shelfPack: wraps to a new shelf and never overlaps components', () => {
  const box = (id, w, h) => ({ pos: { [id]: { x: 0, y: 0 } }, minx: 0, miny: 0, w, h })
  const boxes = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => box(id, 200, 100))
  const out = shelfPack(boxes, { gap: 48, margin: 24 })
  assert.equal(Object.keys(out).length, 6)
  assert.ok(new Set(Object.values(out).map((p) => p.y)).size >= 2, 'expected a wrap to a second shelf')
  const rects = boxes.map((b) => {
    const id = Object.keys(b.pos)[0]
    return { x: out[id].x, y: out[id].y, w: b.w, h: b.h }
  })
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const A = rects[i]
      const B = rects[j]
      const overlap = A.x < B.x + B.w && B.x < A.x + A.w && A.y < B.y + B.h && B.y < A.y + A.h
      assert.ok(!overlap, `boxes ${i} and ${j} overlap`)
    }
  }
})

test('forceLayout: a multi-component layout is deterministic across runs', () => {
  assert.deepEqual(buildChapterGraph(disjoint).layout, buildChapterGraph(disjoint).layout)
})

// Two disjoint pairs (1↔2, 3↔4) and a lone node (5) with no exits — three components.
const disjoint = [
  { id: 1, name: 'A', exits: [{ to_encounter_id: '2' }] },
  { id: 2, name: 'B', exits: [] },
  { id: 3, name: 'C', exits: [{ to_encounter_id: '4' }] },
  { id: 4, name: 'D', exits: [] },
  { id: 5, name: 'Lone', exits: [] },
]

test('buildChapterGraph: disconnected components + an isolated node all get positions', () => {
  const g = buildChapterGraph(disjoint)
  for (const n of g.nodes) {
    const p = g.layout[n.id]
    assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), `bad position for ${n.id}`)
  }
  assert.ok(g.deadEnds.has('5')) // isolated node is a dead-end (0 neighbours)
})

test('buildChapterGraph: with no passage entered, no room is called a dead-end (l7q7)', () => {
  const g = buildChapterGraph([{ id: 1, name: 'A', exits: [] }, { id: 2, name: 'B', exits: [{ label: 'stairs up' }] }])
  assert.equal(g.deadEnds.size, 0)
})

test('buildChapterGraph: a room carries its status, old names read as today’s (l7q7)', () => {
  const g = buildChapterGraph([{ id: 1, name: 'A', status: 'run' }, { id: 2, name: 'B' }])
  assert.deepEqual(g.nodes.map((n) => n.status), ['executing', 'prepared'])
})

test('buildChapterGraph tolerates empty / missing input', () => {
  const g = buildChapterGraph([])
  assert.deepEqual(g.nodes, [])
  assert.deepEqual(g.passages, [])
  assert.deepEqual(g.exitPorts, [])
  assert.equal(g.stats.connections, 0)
  assert.deepEqual(layerLayout([], []), {})
})

test('reseedNodes: saved layout until dragged; after a drag live positions win, new nodes use saved', () => {
  const saved = { 1: { x: 1, y: 1 }, 2: { x: 2, y: 2 }, 3: { x: 3, y: 3 } }
  const local = [{ id: '1', position: { x: 9, y: 9 } }, { id: '2', position: { x: 2, y: 2 } }]
  assert.equal(reseedNodes(false, local, saved), saved)
  assert.deepEqual(reseedNodes(true, local, saved), { 1: { x: 9, y: 9 }, 2: { x: 2, y: 2 }, 3: { x: 3, y: 3 } })
})

test('buildChapterGraph (vwum): kind rides on each side; explicit one_way draws from its side', () => {
  const g = buildChapterGraph([
    { id: 1, name: 'A', exits: [{ to_encounter_id: '2', kind: 'stairs' }, { to_encounter_id: '3' }, { to_encounter_id: '4', kind: 'one_way' }, { label: 'portal', kind: 'teleport' }] },
    { id: 2, name: 'B', exits: [{ to_encounter_id: '1', kind: 'stairs' }] },
    { id: 3, name: 'C', exits: [{ to_encounter_id: '1', kind: 'one_way' }] }, // reverse exists, only C side one-way
    { id: 4, name: 'D', exits: [{ to_encounter_id: '1', kind: 'one_way' }] }, // both sides one-way
  ])
  const ab = passageBetween(g, '1', '2')
  assert.equal(ab.twoWay, true)
  assert.deepEqual([ab.sourceKind, ab.targetKind], ['stairs', 'stairs'])
  const ac = passageBetween(g, '1', '3')
  assert.equal(ac.twoWay, false)
  assert.deepEqual([ac.source, ac.target], ['3', '1']) // arrow from the exit marked one_way
  assert.equal(ac.sourceKind, 'one_way')
  const ad = passageBetween(g, '1', '4')
  assert.equal(ad.twoWay, true) // both marked one_way → plain two-way, not refused
  assert.equal(g.exitEdges.find((x) => x.label === 'portal').kind, 'teleport')
})

test('edgeStroke (vwum): teleport dotted over secret dash; stairs double; open solid', () => {
  assert.deepEqual(edgeStroke({}), { dash: undefined, double: false })
  assert.deepEqual(edgeStroke({ targetSecret: true }), { dash: '6 4', double: false })
  assert.deepEqual(edgeStroke({ sourceKind: 'teleport', sourceSecret: true }), { dash: '1 4', double: false })
  assert.deepEqual(edgeStroke({ targetKind: 'stairs', sourceSecret: true }), { dash: '6 4', double: true })
  assert.deepEqual(edgeStroke({ sourceKind: 'locked' }), { dash: undefined, double: false }) // caption only
})

test('midPoint (vwum): middle point of an odd polyline, middle-segment midpoint of an even one', () => {
  assert.deepEqual(midPoint([{ x: 0, y: 0 }, { x: 10, y: 20 }]), { x: 5, y: 10 })
  assert.deepEqual(midPoint([{ x: 0, y: 0 }, { x: 7, y: 7 }, { x: 10, y: 0 }]), { x: 7, y: 7 })
  assert.deepEqual(midPoint([{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 4, y: 0 }, { x: 10, y: 0 }]), { x: 3, y: 0 })
})
