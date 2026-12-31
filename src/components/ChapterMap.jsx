import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { ReactFlow, Background, Controls, MiniMap, Handle, Position, useNodesState, useInternalNode, useReactFlow, useNodesInitialized, EdgeLabelRenderer } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { onLeave } from '../store/store.js'
import { buildChapterGraph, boundaryPoint, sideText, edgeStroke, midPoint, seedPositions, reseedBends, reseedNodes, insertWaypoint, withBends, layoutSnapshot } from '../chapterGraph.js'
import { ROOM_TYPE_LABELS } from '../model.js'

// 8hda: an INTERACTIVE node-link map of a chapter — pan (drag canvas), zoom (scroll),
// drag a room to rearrange. Rooms are cards; a PASSAGE is a straight centre-to-centre
// line (one-way = arrow toward the target at its card edge, two-way = plain line);
// each side's label sits at its own end so a two-way passage's two labels don't
// overlap; a secret passage is dashed with a lock at the secret end; and an exit that
// leaves the chapter hangs off its room as a small circle. Collapsible by its title.
const ROOM_FILL = {
  combat: '#f3d4d4',
  hazard: '#f6e3c2',
  haunt: '#e7d6f1',
  exploration: '#d5ecd8',
  social: '#d0e3f7',
  knowledge: '#cfe8ec',
  empty: '#e6e6e6',
}
const EDGE_COLOR = '#8a8f98'
// xgxb: the zoom at which a room card's 13px name reads as ~10px or more on screen.
const READABLE_ZOOM = 0.75
// ph27: fit keeps the left edge clear of the zoom controls (15px in, 44px wide on
// touch; see .react-flow__controls-button), so no room lands under them.
const FIT = { padding: { top: 0.1, right: 0.1, bottom: 0.1, left: '70px' } }

// Handles sit at the node's exact centre (hidden) so passages run centre-to-centre
// and the opaque card hides the stub; edges attach at the card edge via geometry below.
const CENTRED_HANDLE = { left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: 1, height: 1, minWidth: 1, minHeight: 1, border: 'none', opacity: 0, pointerEvents: 'none' }

function RoomNode({ data }) {
  return (
    <div
      className="map-room"
      data-dead-end={data.dead || undefined}
      // xgxb: no red outline — most dungeon rooms are dead ends, so red stopped meaning
      // anything; the type line still says "dead-end".
      style={{ background: ROOM_FILL[data.roomType] || ROOM_FILL.empty }}
      title={data.name}
    >
      <Handle type="target" position={Position.Top} style={CENTRED_HANDLE} />
      <Handle type="source" position={Position.Top} style={CENTRED_HANDLE} />
      <div className="map-room-name">{data.name}</div>
      <div className="map-room-type">
        {ROOM_TYPE_LABELS[data.roomType] || data.roomType}
        {data.dead ? ' · dead-end' : ''}
      </div>
    </div>
  )
}

// A boundary exit: a small circle hung off the room; the exit label rides on its edge.
function ExitNode() {
  return (
    <div className="map-exit" title="Exit leaving the chapter">
      <Handle type="target" position={Position.Top} style={CENTRED_HANDLE} />
      <Handle type="source" position={Position.Top} style={CENTRED_HANDLE} />
    </div>
  )
}
// xgxb: fit the whole chapter on open, unless that shrinks rooms to unreadable chips;
// then open on the first room at a readable zoom and let the GM pan (or press fit).
function OpenReadable() {
  const rf = useReactFlow()
  const ready = useNodesInitialized()
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    done.current = true
    Promise.resolve(rf.fitView(FIT)).then(() => {
      if (rf.getZoom() >= READABLE_ZOOM) return
      const first = rf.getNodes().find((n) => n.type === 'room')
      if (!first) return
      const w = first.measured?.width ?? 132
      const h = first.measured?.height ?? 40
      rf.setCenter(first.position.x + w / 2, first.position.y + h / 2, { zoom: READABLE_ZOOM })
    })
  }, [ready, rf])
  return null
}

// muz0.2: the chapter's battle-map image, drawn as a fixed node at the flow origin
// (natural pixel size) underneath the rooms, so it pans/zooms with the graph and the
// GM can drag rooms onto their real spots. Not draggable/selectable; never saved.
const MAP_IMAGE_ID = '__map-image'

// muz0.3: the GM's rotate/scale of the image, persisted on map_image. Rotation is a
// quarter-turn (0/90/180/270); scale is clamped to 10%..400%. Missing → 0 / 1.
export const SCALE_MIN = 0.1
export const SCALE_MAX = 4
export function imageTransform(img) {
  const r = Math.round(Number(img?.rotation) / 90) * 90
  const s = Number(img?.scale)
  return {
    rotation: Number.isFinite(r) ? ((r % 360) + 360) % 360 : 0,
    scale: Number.isFinite(s) && s > 0 ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, s)) : 1,
  }
}

// Scale resizes the node (so fitView and the minimap see the real footprint);
// rotation spins the picture about its centre.
function MapImageNode({ data }) {
  const { rotation, scale } = imageTransform(data)
  return (
    <img
      className="map-image"
      src={data.url}
      alt="Chapter map"
      width={Math.round(data.width * scale)}
      height={Math.round(data.height * scale)}
      style={rotation ? { transform: `rotate(${rotation}deg)` } : undefined}
      draggable={false}
    />
  )
}
const nodeTypes = { room: RoomNode, exit: ExitNode, mapImage: MapImageNode }

// Rotate a quarter-turn and scale; each change sends the whole map_image back.
function MapImageControls({ mapImage, onChange }) {
  const { rotation, scale } = imageTransform(mapImage)
  return (
    <>
      <button type="button" className="link" onClick={() => onChange({ ...mapImage, rotation: (rotation + 90) % 360, scale })}>
        Rotate 90° ({rotation}°)
      </button>
      <label>
        Scale{' '}
        <input
          type="range"
          aria-label="map image scale"
          min={SCALE_MIN * 100}
          max={SCALE_MAX * 100}
          step={5}
          value={Math.round(scale * 100)}
          onChange={(e) => onChange({ ...mapImage, rotation, scale: Number(e.target.value) / 100 })}
        />{' '}
        {Math.round(scale * 100)}%
      </label>
    </>
  )
}

// The centre + half-extents of an internal React Flow node (measured, with fallbacks).
function boxOf(n) {
  const w = n.measured?.width || (n.type === 'exit' ? 36 : 132)
  const h = n.measured?.height || (n.type === 'exit' ? 36 : 46)
  const x = n.internals.positionAbsolute.x + w / 2
  const y = n.internals.positionAbsolute.y + h / 2
  return { x, y, hw: w / 2, hh: h / 2 }
}

// Unit vector a → b (zero-length → +x, so a label still has a direction).
function unit(a, b) {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  return len ? { x: (b.x - a.x) / len, y: (b.y - a.y) / len } : { x: 1, y: 0 }
}

// quss: where a passage's two side captions go. Each caption hangs off a point just
// past its own card edge (sb/tb), pushed outward along its end segment (su leaves the
// source, tu enters the target), so it never slides under the card it belongs to.
// Each spot is {x, y, d}: the box's near edge sits at (x, y) and the box extends
// toward d. When both can't fit end to end in the gap between the cards (a short
// edge), `stacked` is set: the edge draws one two-line label mid-line instead, each
// line led by its room's code. Widths are estimated from the text (10px font, see
// .map-edge-label).
const CAP_GAP = 6
const capWidth = (s) => s.length * 6 + 8
const CAP_H = 14
export function captionSpots(sb, tb, su, tu, sText, tText, straight) {
  const along = (u, w) => Math.abs(u.x) * w + Math.abs(u.y) * CAP_H
  const gap = Math.hypot(tb.x - sb.x, tb.y - sb.y)
  const stacked = !!(straight && sText && tText && along(su, capWidth(sText)) + along(tu, capWidth(tText)) + 4 * CAP_GAP > gap)
  const spot = (p, u) => ({ x: p.x + u.x * CAP_GAP, y: p.y + u.y * CAP_GAP, d: u })
  return { stacked, s: spot(sb, su), t: spot(tb, { x: -tu.x, y: -tu.y }) }
}

// Where a stacked label goes: mid-line when it clears both cards (sc/tc: centre and
// half-extents) and leaves MIN_LINE_SHOWN px of line showing at each end; otherwise just past the cards' sides, on the side
// the line's normal points to, with `leader` {from, to} joining it to the line's middle.
const MIN_LINE_SHOWN = 12
export function stackSpot(sb, tb, su, lines, sc, tc) {
  const w = Math.max(...lines.map(capWidth))
  const h = lines.length * CAP_H
  const mid = { x: (sb.x + tb.x) / 2, y: (sb.y + tb.y) / 2 }
  const hits = (c) => Math.abs(mid.x - c.x) < w / 2 + c.hw && Math.abs(mid.y - c.y) < h / 2 + c.hh
  // 33kj: the line (and a one-way arrowhead, 10px at tb) must still show past the
  // label at each end, or the GM can't see where the passage runs or which way.
  const inside = Math.min(su.x ? w / 2 / Math.abs(su.x) : Infinity, su.y ? h / 2 / Math.abs(su.y) : Infinity)
  const shown = Math.hypot(tb.x - sb.x, tb.y - sb.y) / 2 - inside
  if (!hits(sc) && !hits(tc) && shown >= MIN_LINE_SHOWN) return { x: mid.x, y: mid.y, d: { x: 0, y: 0 }, leader: null }
  const n = { x: -su.y, y: su.x }
  const reach = (c) => Math.abs(n.x) * c.hw + Math.abs(n.y) * c.hh
  const off = Math.max(reach(sc), reach(tc)) + CAP_GAP
  const at = { x: mid.x + n.x * off, y: mid.y + n.y * off }
  return { ...at, d: n, leader: { from: mid, to: at } }
}

// A room's map code: the name's first word when it has a digit ("A3 Closet" -> "A3"),
// else the whole name.
export const roomCode = (name = '') => name.match(/^\S*\d\S*/)?.[0] || name

// CSS transform that puts a caption's near edge at a spot (percentages are the box's own size).
function capTransform({ x, y, d }) {
  const m = Math.max(Math.abs(d.x), Math.abs(d.y)) || 1
  return `translate(${-50 + (d.x / m) * 50}%, ${-50 + (d.y / m) * 50}%) translate(${x}px, ${y}px)`
}

// xc9v: touch has no double-click, so a long press (touch only) stands in for it on
// passages and bends. `ref` holds the one pending press per edge, so a re-render
// mid-press (a bend drag re-renders) can't orphan the timer. Moving a finger more
// than a few px cancels it (that's a drag/pan, not a press). `fire` gets the press
// point as {clientX, clientY}.
export const LONG_PRESS_MS = 500
export function longPress(ref, fire, ms = LONG_PRESS_MS) {
  const stop = () => {
    clearTimeout(ref.current?.timer)
    ref.current = null
  }
  return {
    onPointerDown: (e) => {
      if (e.pointerType !== 'touch') return
      stop()
      const pt = { clientX: e.clientX, clientY: e.clientY }
      ref.current = { ...pt, timer: setTimeout(() => ((ref.current = null), fire(pt)), ms) }
    },
    onPointerMove: (e) => {
      const p = ref.current
      if (p && Math.hypot(e.clientX - p.clientX, e.clientY - p.clientY) > 8) stop()
    },
    onPointerUp: stop,
    onPointerCancel: stop,
  }
}

// A legend swatch drawn with the map's own strokes, so the legend matches the map.
function LegendStroke({ dash, double, arrow }) {
  return (
    <svg className="map-legend-stroke" width="28" height="10" viewBox="0 0 28 10" aria-hidden="true">
      {double ? (
        <>
          <line x1="1" y1="3.2" x2="27" y2="3.2" stroke={EDGE_COLOR} strokeWidth={1.6} />
          <line x1="1" y1="6.8" x2="27" y2="6.8" stroke={EDGE_COLOR} strokeWidth={1.6} />
        </>
      ) : (
        <line x1="1" y1="5" x2={arrow ? 19 : 27} y2="5" stroke={EDGE_COLOR} strokeWidth={1.6} strokeDasharray={dash} strokeLinecap={dash === '1 4' ? 'round' : undefined} />
      )}
      {arrow && <polygon points="27,5 18,1 18,9" fill={EDGE_COLOR} />}
    </svg>
  )
}

// A passage between two rooms (or a room and an exit port). Line runs centre-to-centre
// through the GM's bend points (muz0.4); a one-way passage adds an arrowhead at the
// target's card edge; each side's label sits at its own card edge; a secret side is
// dashed with a lock. Double-click (touch: long-press) the line to add a bend; drag a
// bend to move it; double-click (touch: long-press) a bend to remove it.
function PassageEdge({ id, source, target, data }) {
  const s = useInternalNode(source)
  const t = useInternalNode(target)
  const { screenToFlowPosition } = useReactFlow()
  const pressRef = useRef(null)
  useEffect(() => () => clearTimeout(pressRef.current?.timer), []) // no press fires after unmount
  if (!s || !t) return null
  const sc = boxOf(s)
  const tc = boxOf(t)
  const wps = data.waypoints || []
  const first = wps[0] || tc // the point the line leaves the source toward
  const last = wps[wps.length - 1] || sc // the point the line enters the target from
  const path = `M ${[sc, ...wps, tc].map((p) => `${p.x},${p.y}`).join(' L ')}`
  const tb = boundaryPoint(last, tc) // target card edge — arrow sits here
  const sb = boundaryPoint(first, sc) // source card edge
  const stroke = edgeStroke(data)
  const maskId = `dbl-${id.replace(/[^\w-]/g, '-')}`
  const ang = (Math.atan2(tb.y - last.y, tb.x - last.x) * 180) / Math.PI
  const su = unit(sc, first)
  const tu = unit(last, tc)
  const sText = sideText(data.sourceSecret, data.sourceLabel, data.sourceSkill, data.sourceDC, data.sourceKind)
  const tText = sideText(data.targetSecret, data.targetLabel, data.targetSkill, data.targetDC, data.targetKind)
  const cap = captionSpots(sb, tb, su, tu, sText, tText, wps.length === 0)
  const stackLines = cap.stacked ? [`${roomCode(s.data?.name)} · ${sText}`, `${roomCode(t.data?.name)} · ${tText}`] : null
  const stack = stackLines && sText !== tText ? stackSpot(sb, tb, su, stackLines, sc, tc) : null
  const mid = midPoint([sb, ...wps, tb])
  const onChange = data.onWaypointsChange
  const at = (e) => screenToFlowPosition({ x: e.clientX, y: e.clientY })
  const addBend = (e) => onChange(id, insertWaypoint(sc, wps, tc, at(e)))
  return (
    <>
      {stroke.double && (
        // Stairs: a double line. The mask cuts a real gap down the middle (not a
        // background-coloured stroke), so a map image shows through it.
        <mask id={maskId} maskUnits="userSpaceOnUse" x="-100000" y="-100000" width="200000" height="200000">
          <path d={path} fill="none" stroke="#fff" strokeWidth={5} />
          <path d={path} fill="none" stroke="#000" strokeWidth={1.8} />
        </mask>
      )}
      <path
        className="react-flow__edge-path"
        d={path}
        fill="none"
        // Inline: React Flow's .react-flow__edge-path CSS beats SVG attributes.
        style={{ stroke: EDGE_COLOR, strokeWidth: stroke.double ? 5 : 1.6 }}
        strokeDasharray={stroke.dash}
        strokeLinecap={stroke.dash === '1 4' ? 'round' : undefined}
        mask={stroke.double ? `url(#${maskId})` : undefined}
        data-stroke={[stroke.double && 'double', stroke.dash === '1 4' ? 'dotted' : stroke.dash ? 'dashed' : ''].filter(Boolean).join(' ') || 'solid'}
      />
      {onChange && (
        // A wide invisible stroke so the thin line is easy to double-click.
        <path className="map-edge-hit nodrag nopan" d={path} fill="none" stroke="transparent" strokeWidth={14} onDoubleClick={addBend} {...longPress(pressRef, addBend)}>
          <title>Double-click (or long-press) to add a bend</title>
        </path>
      )}
      {onChange &&
        wps.map((p, i) => {
          const remove = () => onChange(id, wps.filter((_, j) => j !== i))
          const lp = longPress(pressRef, remove)
          return (
            <circle
              key={i}
              className="map-bend nodrag nopan"
              cx={p.x}
              cy={p.y}
              r={5}
              onPointerDown={(e) => {
                const el = e.currentTarget
                const pid = e.pointerId
                el.setPointerCapture(pid)
                // Release the capture before removing: React reuses this circle (key=i)
                // for the next bend, which a still-down finger would otherwise drag.
                longPress(pressRef, () => {
                  if (el.hasPointerCapture(pid)) el.releasePointerCapture(pid)
                  remove()
                }).onPointerDown(e)
              }}
              onPointerMove={(e) => {
                lp.onPointerMove(e)
                if (e.currentTarget.hasPointerCapture(e.pointerId)) onChange(id, wps.map((q, j) => (j === i ? at(e) : q)))
              }}
              onPointerUp={lp.onPointerUp}
              onPointerCancel={lp.onPointerCancel}
              onDoubleClick={remove}
            >
              <title>Drag to move · double-click (or long-press) to remove</title>
            </circle>
          )
        })}
      {!data.twoWay && (
        <g transform={`translate(${tb.x} ${tb.y}) rotate(${ang})`}>
          <polygon points="0,0 -10,-4.5 -10,4.5" fill={EDGE_COLOR} />
        </g>
      )}
      {stack?.leader && (
        // The off-line stacked label's leader to the middle of its line.
        <line x1={stack.leader.from.x} y1={stack.leader.from.y} x2={stack.leader.to.x} y2={stack.leader.to.y} stroke={EDGE_COLOR} strokeWidth={1} />
      )}
      <EdgeLabelRenderer>
        {/* Both sides say the same (a teleporter set on both ends): once, mid-line. */}
        {sText && sText === tText ? (
          <div className="map-edge-label" style={{ transform: `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)` }}>{sText}</div>
        ) : stack ? (
          // Too short for one caption per end: one label, a line per room.
          <div className="map-edge-label" style={{ transform: capTransform(stack) }}>
            {stackLines.map((l, i) => <div key={i}>{l}</div>)}
          </div>
        ) : (
          <>
            {sText && (
              <div className="map-edge-label" style={{ transform: capTransform(cap.s) }}>{sText}</div>
            )}
            {tText && (
              <div className="map-edge-label" style={{ transform: capTransform(cap.t) }}>{tText}</div>
            )}
          </>
        )}
      </EdgeLabelRenderer>
    </>
  )
}
const edgeTypes = { passage: PassageEdge }

export default function ChapterMap({ encounters, onOpenEncounter, positions, onPositionsChange, mapImage, onMapImageChange }) {
  const [collapsed, setCollapsed] = useState(false)
  const [showImage, setShowImage] = useState(true)
  const { nodes: rooms, exitPorts, passages, exitEdges, layout, deadEnds, stats } = useMemo(() => buildChapterGraph(encounters), [encounters])

  // The GM's saved layout, read via a ref so a save doesn't re-seed (which would fight
  // the drag); the graph STRUCTURE changing (rooms added/removed) does re-seed.
  const positionsRef = useRef(positions)
  positionsRef.current = positions

  // Drag state (see the save-on-unmount effect below); declared first so the seed
  // effects can read it.
  const dirtyRef = useRef(false)
  const latestRef = useRef({ nodes: [], waypoints: {} })
  const [nodes, setNodes, onNodesChange] = useNodesState([])
  useEffect(() => {
    // Seed rooms AND exit ports: a saved position wins, else the force layout (new
    // nodes auto-place). Port ids (exit:<room>:<idx>) are stable while the exit list is.
    const seeded = seedPositions([...rooms, ...exitPorts], reseedNodes(dirtyRef.current, latestRef.current.nodes, positionsRef.current), layout)
    setNodes([
      ...rooms.map((n) => ({ id: n.id, type: 'room', position: seeded[n.id], data: { name: n.name, roomType: n.roomType, dead: deadEnds.has(n.id) } })),
      ...exitPorts.map((p) => ({ id: p.id, type: 'exit', position: seeded[p.id], data: {}, draggable: true })),
    ])
  }, [rooms, exitPorts, layout, deadEnds, setNodes])

  // The image node is derived, not part of the dragged/saved node state.
  const imageNode = useMemo(
    () =>
      mapImage?.url
        ? { id: MAP_IMAGE_ID, type: 'mapImage', position: { x: 0, y: 0 }, data: mapImage, zIndex: -1, draggable: false, selectable: false, focusable: false, hidden: !showImage }
        : null,
    [mapImage, showImage],
  )
  const allNodes = useMemo(() => (imageNode ? [imageNode, ...nodes] : nodes), [imageNode, nodes])

  // Drags (rooms, ports, bends) only mutate local state; mark the layout dirty and flush
  // ONE save of the full layout (live nodes + bends, gone ones pruned) on unmount —
  // leaving the Map tab, closing the chapter, hiding or closing the tab — instead of a PUT per drag.

  // muz0.4: each edge's bend points, re-seeded when the graph structure changes.
  const [waypoints, setWaypoints] = useState({})
  useEffect(() => {
    setWaypoints(reseedBends(dirtyRef.current, latestRef.current.waypoints, positionsRef.current, [...passages, ...exitEdges].map((e) => e.id)))
  }, [passages, exitEdges])
  const onWaypointsChange = useCallback((id, pts) => {
    dirtyRef.current = true
    setWaypoints((w) => withBends(w, id, pts))
  }, [])

  latestRef.current = { nodes, waypoints }
  const onNodeDragStop = useCallback(() => {
    dirtyRef.current = true
  }, [])
  const saveRef = useRef(onPositionsChange)
  saveRef.current = onPositionsChange
  useEffect(() => {
    const save = () => {
      if (!dirtyRef.current || !saveRef.current) return
      dirtyRef.current = false
      saveRef.current(layoutSnapshot(latestRef.current.nodes, latestRef.current.waypoints))
    }
    const off = onLeave(save) // hiding or closing the tab (byy2)
    return () => {
      off()
      save()
    }
  }, [])

  // Passages (rooms) + boundary exits (room → port) both render via PassageEdge.
  const edges = useMemo(() => {
    const bend = (id) => ({ waypoints: waypoints[id], onWaypointsChange: onPositionsChange ? onWaypointsChange : undefined })
    return [
      ...passages.map((p) => ({ id: p.id, source: p.source, target: p.target, type: 'passage', data: { twoWay: p.twoWay, sourceLabel: p.sourceLabel, targetLabel: p.targetLabel, sourceSecret: p.sourceSecret, targetSecret: p.targetSecret, sourceSkill: p.sourceSkill, sourceDC: p.sourceDC, targetSkill: p.targetSkill, targetDC: p.targetDC, sourceKind: p.sourceKind, targetKind: p.targetKind, ...bend(p.id) } })),
      ...exitEdges.map((x) => ({ id: x.id, source: x.source, target: x.target, type: 'passage', data: { twoWay: false, sourceLabel: '', targetLabel: x.label, sourceSecret: false, targetSecret: x.secret, targetSkill: x.skill, targetDC: x.dc, targetKind: x.kind, ...bend(x.id) } })),
    ]
  }, [passages, exitEdges, waypoints, onWaypointsChange, onPositionsChange])

  const onNodeClick = useCallback((_, node) => node.type === 'room' && onOpenEncounter(node.id), [onOpenEncounter])
  const hasContent = passages.length > 0 || exitPorts.length > 0 || Boolean(imageNode)

  return (
    <section className="chapter-map" data-testid="chapter-map">
      <button type="button" className="map-title summary-toggle" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
        <span className="chapter-caret" aria-hidden="true">{collapsed ? '▸' : '▾'}</span> Map —{' '}
        {stats.rooms} room{stats.rooms === 1 ? '' : 's'} · {stats.connections} passage{stats.connections === 1 ? '' : 's'} · {stats.exits} exit
        {stats.exits === 1 ? '' : 's'} · {stats.loops} loop{stats.loops === 1 ? '' : 's'}
      </button>

      {!collapsed &&
        (!hasContent ? (
          <p className="muted">{stats.rooms ? 'No exits on these rooms yet — add Exits on an encounter.' : 'No encounters in this chapter yet.'}</p>
        ) : (
          <>
            <div className="map-canvas" data-testid="map-canvas">
              <ReactFlow
                nodes={allNodes}
                edges={edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodesChange={onNodesChange}
                onNodeDragStop={onNodeDragStop}
                onNodeClick={onNodeClick}
                minZoom={0.1}
                zoomOnDoubleClick={false} // double-click adds/removes passage bends
                nodesConnectable={false}
                deleteKeyCode={null} // nc359: rooms are the chapter's encounters, not the map's to delete
                proOptions={{ hideAttribution: false }}
              >
                <OpenReadable />
                <Background gap={20} color="#2a3033" />
                <Controls showInteractive={false} fitViewOptions={FIT} />
                <MiniMap pannable zoomable bgColor="var(--panel)" maskColor="rgba(0, 0, 0, 0.55)" nodeColor={(n) => (n.type === 'mapImage' ? 'transparent' : n.type === 'exit' ? '#8a8f98' : ROOM_FILL[n.data?.roomType] || ROOM_FILL.empty)} />
              </ReactFlow>
            </div>
            {imageNode && (
              <div className="map-image-controls">
                <button type="button" className="link" onClick={() => setShowImage((v) => !v)}>
                  {showImage ? 'Hide map image' : 'Show map image'}
                </button>
                {showImage && onMapImageChange && <MapImageControls mapImage={mapImage} onChange={onMapImageChange} />}
              </div>
            )}
            <p className="map-legend muted">
              <LegendStroke /> two-way · <LegendStroke arrow /> one-way · <LegendStroke dash="6 4" /> secret (captioned on the side it's hidden from) ·{' '}
              <LegendStroke double /> stairs · <LegendStroke dash="1 4" /> teleport · ○ exit leaving the chapter
            </p>
            <details className="map-help muted">
              <summary>How to use the map</summary>
              Drag to pan, scroll to zoom, drag a room to rearrange, click a room to open it. Double-click (touch: long-press) a passage to bend it;
              drag a bend to move it, double-click or long-press it to remove.
            </details>
          </>
        ))}
    </section>
  )
}
