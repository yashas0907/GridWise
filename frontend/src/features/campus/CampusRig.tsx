/**
 * The GridWise campus as an isometric digital twin: substation, building clusters, solar
 * field, battery yard, EV hub and the campus switchyard, connected by cable runs.
 *
 * Every state is data from `twinHour`: line width and animation speed follow power, dashes
 * and arrows travel the way energy moves, the battery ladder shows its state of charge,
 * windows go dark in proportion to unserved load, the EV hub only has cars while the fleet is
 * plugged in, panels show curtailment, and the grid is cut during an outage. Flows end at the
 * switchyard: the optimizer does not decide which source feeds which building, so the rig
 * never draws that. Roads, trees and the sky are setting, not data.
 */
import { type KeyboardEvent, type ReactNode, useId } from 'react'
import { focusBox, parseViewBox, useCamera } from './useCamera'
import { RIG_VIEWBOX, RIG_VIEWBOX_NARROW, screenBox, VOLUMES } from './geometry'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatHourRange, formatPower } from '../../domain/format'
import { flowWidth, type Flow, type FlowId, type TwinHour, type TwinNodeId } from '../../domain/twin'
import { cardModel } from '../twin/cards'
import { isoBox, isoPath, points, project, type Vec3 } from './iso'
import { usePaint } from './campusTheme'

/** Campus bus and charging: ivory (the campus) and battery violet; selection is neutral ivory. */
const VOLT = '#f5ede3'
const CYAN = '#f5ede3'
const DANGER = '#ff5468'

type AssetId = Exclude<TwinNodeId, 'bus'>
type Box5 = readonly [number, number, number, number, number]

// ---------------------------------------------------------------------------------------
// Site plan (world units; x runs to the lower right, y to the lower left, z up)
// ---------------------------------------------------------------------------------------

const SLAB = { x0: -350, y0: -390, x1: 330, y1: 320, h: 6 }
const ROADS: Array<[number, number, number, number]> = [
  [-350, -178, 680, 24],
  [160, -390, 24, 710],
]
const TREES: Array<[number, number, number]> = [
  [-320, 120, 1], [-290, 190, 0.8], [-250, 260, 1.1], [-205, 300, 0.9], [-330, 270, 0.9],
  [230, -330, 1], [290, -270, 0.8], [260, -210, 1.1], [300, -350, 0.9],
  [-110, -120, 0.7], [-60, -110, 0.8], [230, 270, 1], [290, 240, 0.8], [60, -110, 0.7],
]
const CRITICAL: Box5[] = [
  [-182, -340, 72, 58, 104],
  [-100, -336, 58, 54, 70],
  [-180, -270, 54, 50, 48],
]
const FLEXIBLE: Box5[] = [
  [6, -332, 78, 58, 60],
  [96, -320, 54, 52, 88],
  [20, -262, 62, 48, 40],
]
const BATTERY: Box5[] = [0, 1, 2].map((i) => [216, -48 + i * 36, 76, 26, 30] as const)
const SOLAR_PANELS = Array.from({ length: 20 }, (_, i) => ({ x: -66 + (i % 4) * 46, y: 166 + Math.floor(i / 4) * 26 }))
const EV_BAYS = [0, 1, 2]

/** Cable runs, written node -> switchyard. */
const ROUTES: Record<FlowId, Vec3[]> = {
  grid: [[-286, -40, 0], [-286, -12, 0], [-36, -12, 0]],
  critical: [[-128, -214, 0], [-12, -214, 0], [-12, -36, 0]],
  flexible: [[64, -206, 0], [16, -206, 0], [16, -36, 0]],
  battery: [[208, 6, 0], [36, 6, 0]],
  solar: [[30, 150, 0], [-14, 150, 0], [-14, 36, 0]],
  ev: [[218, 118, 0], [14, 118, 0], [14, 36, 0]],
}


/** Callout anchors (world) for the asset tags. */
const TAGS: Record<TwinNodeId, Vec3> = {
  grid: [-300, -40, 172],
  critical: [-140, -300, 140],
  flexible: [120, -300, 128],
  battery: [330, -66, 70],
  solar: [40, 316, 0],
  ev: [262, 214, -6],
  bus: [0, 0, 82],
}

const NODE_ORDER: TwinNodeId[] = ['grid', 'critical', 'flexible', 'bus', 'battery', 'solar', 'ev']

// ---------------------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------------------

function hull(pts: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Array<[number, number]> = []
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop()
    lower.push(p)
  }
  const upper: Array<[number, number]> = []
  for (const p of [...sorted].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop()
    upper.push(p)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/** A box's shadow on the ground, cast away from the sun. */
function shadow([x, y, w, d, h]: Box5, sun: { dx: number; dy: number }): string {
  const base: Vec3[] = [[x, y, 0], [x + w, y, 0], [x + w, y + d, 0], [x, y + d, 0]]
  const cast = base.map(([bx, by]) => [bx + sun.dx * h, by + sun.dy * h, 0] as Vec3)
  return hull([...base, ...cast].map(project)).map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ')
}


/** Windows on the two visible faces of a building, as small parallelograms in a fixed order. */
function windowQuads([x, y, w, d, h]: Box5): string[] {
  const quads: string[] = []
  for (let z = 10; z + 7 < h - 4; z += 12) {
    for (let u = x + 6; u + 6 <= x + w - 4; u += 11) quads.push(points([[u, y + d, z], [u + 6, y + d, z], [u + 6, y + d, z + 7], [u, y + d, z + 7]]))
    for (let v = y + 6; v + 6 <= y + d - 4; v += 11) quads.push(points([[x + w, v, z], [x + w, v + 6, z], [x + w, v + 6, z + 7], [x + w, v, z + 7]]))
  }
  return quads
}

/** Which windows are dark when `darkShare` of the load is unserved: spread, but deterministic. */
function isDark(index: number, total: number, darkShare: number): boolean {
  const dark = Math.round(total * darkShare)
  return (index * 37) % total < dark
}

function activate(event: KeyboardEvent, select: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    select()
  }
}

// ---------------------------------------------------------------------------------------
// Assets
// ---------------------------------------------------------------------------------------

function Building({ box, lit, tone, offset }: { box: Box5; lit: number; tone: 'critical' | 'flexible'; offset: number }) {
  const paint = usePaint()
  const [x, y, w, d, h] = box
  const faces = isoBox(x, y, w, d, h)
  const parapet = isoBox(x + 3, y + 3, w - 6, d - 6, h + 3)
  const quads = windowQuads(box)
  const on = tone === 'critical' ? paint('#f7f2eb') : paint('#e0d9d0')
  return (
    <g>
      <polygon points={faces.left} fill={paint('#261526')} stroke={paint('#4e334e')} strokeWidth="0.7" />
      <polygon points={faces.right} fill={paint('#351e35')} stroke={paint('#4e334e')} strokeWidth="0.7" />
      <polygon points={faces.top} fill={paint('#442844')} stroke={paint('#6c476c')} strokeWidth="0.8" />
      <polygon points={parapet.top} fill={paint('#392139')} stroke={paint('#5f3d5f')} strokeWidth="0.6" />
      {/* rooftop plant */}
      <polygon points={isoBox(x + w * 0.55, y + 8, 12, 10, h + 9).top} fill={paint('#593659')} />
      <polygon points={isoBox(x + w * 0.55, y + 8, 12, 10, h + 9).right} fill={paint('#422742')} />
      {quads.map((q, i) => (
        <polygon key={i} points={q} fill={isDark(i + offset, quads.length + offset, 1 - lit) ? paint('#1d101d') : on} opacity={isDark(i + offset, quads.length + offset, 1 - lit) ? 1 : 0.72} />
      ))}
    </g>
  )
}

function Tree({ at: [x, y, s] }: { at: [number, number, number] }) {
  const paint = usePaint()
  const [tx, ty] = project([x, y, 0])
  return (
    <g>
      <ellipse cx={tx + 6 * s} cy={ty + 2} rx={11 * s} ry={5 * s} fill="#000" opacity="0.28" />
      <line x1={tx} y1={ty} x2={tx} y2={ty - 10 * s} stroke={paint('#3b2f22')} strokeWidth={2.2 * s} />
      <circle cx={tx} cy={ty - 17 * s} r={10 * s} fill={paint('#123a2a')} />
      <circle cx={tx - 3 * s} cy={ty - 20 * s} r={6 * s} fill={paint('#1a5139')} />
    </g>
  )
}

function Substation({ outage }: { outage: boolean }) {
  const paint = usePaint()
  const pad = isoBox(-342, -110, 92, 92, 2)
  const fence = isoPath([[-342, -110, 10], [-250, -110, 10], [-250, -18, 10], [-342, -18, 10], [-342, -110, 10]])
  const transformers: Box5[] = [[-330, -100, 24, 26, 22], [-298, -100, 24, 26, 22]]
  const [bx, by] = project([-286, -40, 0])
  const top = by - 128
  const steel = outage ? paint('#8a4552') : paint('#af84af')
  return (
    <g>
      <polygon points={pad.top} fill={paint('#281928')} stroke={paint('#4c334c')} strokeWidth="0.8" />
      {transformers.map((t, i) => {
        const f = isoBox(...t)
        return (
          <g key={i}>
            <polygon points={f.left} fill={paint('#382538')} stroke={paint('#694669')} strokeWidth="0.6" />
            <polygon points={f.right} fill={paint('#442d44')} stroke={paint('#694669')} strokeWidth="0.6" />
            <polygon points={f.top} fill={paint('#553955')} stroke={paint('#775277')} strokeWidth="0.6" />
            <path d={[4, 9, 14, 19].map((u) => isoPath([[t[0] + t[2], t[1] + u + 2, 4], [t[0] + t[2], t[1] + u + 2, 18]])).join(' ')} stroke={paint('#775277')} strokeWidth="0.8" />
            <circle cx={project([t[0] + 12, t[1] + 13, 28])[0]} cy={project([t[0] + 12, t[1] + 13, 28])[1]} r="2.4" fill={outage ? paint(DANGER) : paint(VOLT)} />
          </g>
        )
      })}
      <path d={fence} stroke={paint('#583c58')} strokeWidth="0.8" strokeDasharray="2 3" fill="none" />
      {/* transmission tower */}
      <path
        d={`M${bx - 18} ${by} L${bx - 3} ${top} L${bx + 3} ${top} L${bx + 18} ${by} M${bx - 14} ${by - 32} L${bx + 14} ${by - 32} M${bx - 10} ${by - 66} L${bx + 10} ${by - 66} M${bx - 14} ${by - 32} L${bx + 10} ${by - 66} M${bx + 14} ${by - 32} L${bx - 10} ${by - 66} M${bx - 7} ${by - 96} L${bx + 7} ${by - 96} M${bx - 10} ${by - 66} L${bx + 7} ${by - 96} M${bx + 10} ${by - 66} L${bx - 7} ${by - 96} M${bx - 30} ${top + 14} L${bx + 30} ${top + 14} M${bx - 21} ${top + 34} L${bx + 21} ${top + 34}`}
        stroke={steel}
        strokeWidth="1.4"
        fill="none"
      />
      {[-30, 30, -21, 21].map((dx, i) => (
        <path key={i} d={`M${bx + dx} ${top + (i < 2 ? 14 : 34)} Q ${bx + dx - 200} ${top + 76} ${bx + dx - 470} ${top - 30 + i * 7}`} stroke={outage ? paint(DANGER) : paint(ENERGY_COLORS.grid)} strokeOpacity={outage ? 0.55 : 0.42} strokeWidth="1.1" fill="none" strokeDasharray={outage ? '4 6' : undefined} />
      ))}
    </g>
  )
}

function SolarField({ share, curtailedShare, daylight }: { share: number; curtailedShare: number; daylight: number }) {
  const paint = usePaint()
  const curtailed = Math.round(SOLAR_PANELS.length * curtailedShare)
  return (
    <g>
      {/* inverter cabinet */}
      {(() => {
        const inv = isoBox(-28, 128, 22, 14, 18)
        return (
          <g>
            <polygon points={inv.left} fill={paint('#3b253b')} />
            <polygon points={inv.right} fill={paint('#4c304c')} />
            <polygon points={inv.top} fill={paint('#613e61')} />
          </g>
        )
      })()}
      {SOLAR_PANELS.map(({ x, y }, i) => {
        const face = points([[x, y, 6], [x + 40, y, 6], [x + 40, y + 18, 14], [x, y + 18, 14]])
        const [l1x, l1y] = project([x + 4, y + 2, 0])
        const [l2x, l2y] = project([x + 36, y + 16, 0])
        return (
          <g key={i}>
            <polygon points={points([[x + 6, y + 10, 0], [x + 46, y + 10, 0], [x + 46, y + 26, 0], [x + 6, y + 26, 0]])} fill="#000" opacity="0.22" />
            <line x1={l1x} y1={l1y} x2={l1x} y2={l1y - 7} stroke={paint('#624962')} strokeWidth="1" />
            <line x1={l2x} y1={l2y} x2={l2x} y2={l2y - 13} stroke={paint('#624962')} strokeWidth="1" />
            <polygon points={face} fill={paint('#552a55')} stroke={paint('#c78ac7')} strokeWidth="0.8" />
            <path d={`${isoPath([[x + 13, y, 6], [x + 13, y + 18, 14]])} ${isoPath([[x + 27, y, 6], [x + 27, y + 18, 14]])} ${isoPath([[x, y + 9, 10], [x + 40, y + 9, 10]])}`} stroke={paint('#b57ab5')} strokeWidth="0.55" opacity="0.75" />
            <polygon points={face} fill={paint(ENERGY_COLORS.solar)} opacity={0.04 + 0.55 * share * daylight} />
            {i >= SOLAR_PANELS.length - curtailed && <polygon points={face} fill="url(#rig-hatch)" />}
          </g>
        )
      })}
    </g>
  )
}

function BatteryYard({ socShare, mode }: { socShare: number | null; mode: TwinHour['battery']['mode'] | null }) {
  const paint = usePaint()
  const segments = 10
  const lit = socShare === null ? 0 : Math.round(socShare * segments * BATTERY.length)
  return (
    <g>
      <polygon points={isoBox(208, -56, 92, 120, 2).top} fill={paint('#251825')} stroke={paint('#4d334d')} strokeWidth="0.7" />
      {BATTERY.map(([x, y, w, d, h], unit) => {
        const f = isoBox(x, y, w, d, h)
        const hvac = isoBox(x + w - 18, y + 6, 12, 14, h + 6)
        return (
          <g key={unit}>
            <polygon points={f.left} fill={paint('#432843')} stroke={paint('#8a5f8a')} strokeWidth="0.8" />
            <polygon points={f.right} fill={paint('#523252')} stroke={paint('#8a5f8a')} strokeWidth="0.8" />
            <polygon points={f.top} fill={paint('#653f65')} stroke={paint('#a072a0')} strokeWidth="0.8" />
            <polygon points={hvac.top} fill={paint('#794f79')} />
            <polygon points={hvac.right} fill={paint('#5b395b')} />
            {/* doors on the end face */}
            <path d={`${isoPath([[x + w, y + 9, 2], [x + w, y + 9, h - 3]])} ${isoPath([[x + w, y + 17, 2], [x + w, y + 17, h - 3]])}`} stroke={paint('#8a5f8a')} strokeWidth="0.7" />
            {Array.from({ length: segments }, (_, s) => {
              const on = unit * segments + s < lit
              const sx = x + 5 + s * ((w - 10) / segments)
              const sw = (w - 10) / segments - 1.6
              return <polygon key={s} points={points([[sx, y + d, 9], [sx + sw, y + d, 9], [sx + sw, y + d, 22], [sx, y + d, 22]])} fill={on ? paint(ENERGY_COLORS.battery) : paint('#4e344e')} opacity={on ? 0.95 : 0.7} />
            })}
            {mode && mode !== 'idle' && mode !== 'unavailable' && (() => {
              const [cx, cy] = project([x + w / 2, y + d / 2, h + 1])
              const up = mode === 'discharging'
              return <path d={up ? `M${cx - 6} ${cy + 3} L${cx} ${cy - 4} L${cx + 6} ${cy + 3}` : `M${cx - 6} ${cy - 3} L${cx} ${cy + 4} L${cx + 6} ${cy - 3}`} stroke={paint(ENERGY_COLORS.battery)} strokeWidth="2" fill="none" strokeLinecap="round" />
            })()}
          </g>
        )
      })}
    </g>
  )
}

function EvHub({ charging, pluggedIn }: { charging: boolean; pluggedIn: boolean }) {
  const paint = usePaint()
  const roof = points([[192, 106, 34], [302, 106, 34], [302, 184, 34], [192, 184, 34]])
  return (
    <g>
      <polygon points={isoBox(190, 104, 114, 82, 1).top} fill={paint('#251825')} stroke={paint('#4d334d')} strokeWidth="0.7" />
      {EV_BAYS.map((i) => (
        <path key={`stall${i}`} d={isoPath([[196 + i * 36, 140, 1.5], [196 + i * 36, 182, 1.5]])} stroke={paint('#674967')} strokeWidth="1" />
      ))}
      {EV_BAYS.map((i) => {
        const post = isoBox(204 + i * 36, 110, 8, 7, 24)
        const car = isoBox(200 + i * 36, 140, 22, 38, 11)
        const cabin = isoBox(203 + i * 36, 150, 16, 18, 17)
        return (
          <g key={i}>
            {pluggedIn && (
              <g>
                <polygon points={car.left} fill={paint('#3e283e')} stroke={paint('#6a476a')} strokeWidth="0.6" />
                <polygon points={car.right} fill={paint('#503350')} stroke={paint('#6a476a')} strokeWidth="0.6" />
                <polygon points={car.top} fill={paint('#623e62')} />
                <polygon points={cabin.top} fill={paint('#352135')} />
                <polygon points={cabin.right} fill={paint('#442b43')} />
              </g>
            )}
            <polygon points={post.left} fill={paint('#442844')} />
            <polygon points={post.right} fill={paint('#503050')} />
            <polygon points={post.top} fill={charging ? paint(ENERGY_COLORS.ev) : paint('#724d72')} />
            {charging && <circle cx={project([208 + i * 36, 117, 18])[0]} cy={project([208 + i * 36, 117, 18])[1]} r="2.2" fill={paint(ENERGY_COLORS.ev)} />}
          </g>
        )
      })}
      <polygon points={roof} fill={paint('#573957')} opacity="0.32" stroke={paint('#845e84')} strokeWidth="0.8" />
      {[[192, 106], [302, 106], [302, 184], [192, 184]].map(([px, py], i) => (
        <path key={i} d={isoPath([[px, py, 0], [px, py, 34]])} stroke={paint('#845e84')} strokeWidth="1" />
      ))}
    </g>
  )
}

function Switchyard({ selected }: { selected: boolean }) {
  const paint = usePaint()
  const pad = isoBox(-40, -40, 80, 80, 3)
  const [cx, cy] = project([0, 0, 3])
  return (
    <g>
      <circle cx={cx} cy={cy} r={86} fill="url(#rig-bus-glow)" className="rig-glow" />
      <polygon points={pad.top} fill={paint('#261526')} stroke={paint(VOLT)} strokeOpacity={selected ? 0.9 : 0.45} strokeWidth="1.2" />
      <polygon points={pad.right} fill={paint('#1d101d')} />
      <polygon points={pad.left} fill={paint('#1a0e1a')} />
      {[-18, 0, 18].map((v) => (
        <g key={v}>
          <path d={isoPath([[-28, v, 12], [28, v, 12]])} stroke={paint(VOLT)} strokeWidth="2.2" strokeLinecap="round" />
          <path d={isoPath([[-24, v, 3], [-24, v, 12]])} stroke={paint('#3e6a5c')} strokeWidth="1.2" />
          <path d={isoPath([[24, v, 3], [24, v, 12]])} stroke={paint('#3e6a5c')} strokeWidth="1.2" />
        </g>
      ))}
    </g>
  )
}

// ---------------------------------------------------------------------------------------
// Flows
// ---------------------------------------------------------------------------------------

function FlowRun({ flow, id, maxKw, animate }: { flow: Flow | undefined; id: FlowId; maxKw: number; animate: boolean }) {
  const paint = usePaint()
  const route = ROUTES[id]
  const ordered = flow?.direction === 'fromBus' ? [...route].reverse() : route
  const active = flow?.state === 'active'
  const disconnected = flow?.state === 'disconnected'
  const width = active ? flowWidth(flow?.kw ?? null, maxKw, { min: 2, max: 9 }) : 1.6
  const share = active && flow?.kw != null && maxKw > 0 ? Math.min(1, flow.kw / maxKw) : 0
  const duration = (2.4 - 1.7 * share).toFixed(2)
  const color = paint(ENERGY_COLORS[id])
  const animated = active && animate
  // Arrow on the longest straight run, pointing the way energy moves.
  const screen = ordered.map(project)
  let best = 0
  for (let i = 1; i < screen.length - 1; i++) {
    const len = (a: number) => Math.hypot(screen[a + 1][0] - screen[a][0], screen[a + 1][1] - screen[a][1])
    if (len(i) > len(best)) best = i
  }
  const [ax, ay] = screen[best]
  const [bx, by] = screen[best + 1]
  const angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
  const arrow = Math.max(5, width * 0.9)
  const trench = isoPath(route)
  return (
    <g data-flow={id} data-state={flow?.state ?? 'unavailable'} data-direction={flow?.direction ?? 'none'} data-animated={String(animated)} data-width={width.toFixed(2)}>
      <path d={trench} stroke={paint('#120a12')} strokeWidth={width + 7} strokeLinecap="round" strokeLinejoin="round" fill="none" opacity="0.85" />
      <path d={trench} stroke={disconnected ? paint(DANGER) : paint('#442b44')} strokeWidth={disconnected ? 1.6 : 2} strokeDasharray={disconnected ? '6 6' : undefined} strokeLinecap="round" strokeLinejoin="round" fill="none" className="rig-trace" pathLength={1} />
      {active && (
        <>
          <path d={isoPath(ordered)} stroke={color} strokeWidth={width + 9} opacity={0.08 + 0.14 * share} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path d={isoPath(ordered)} stroke={color} strokeWidth={width} opacity="0.35" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path
            d={isoPath(ordered)}
            stroke={color}
            strokeWidth={width}
            strokeDasharray="2 22"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={animated ? 'twin-flow-animated' : undefined}
            style={animated ? { animationDuration: `${duration}s` } : undefined}
          />
          <polygon
            points={`${-arrow},${-arrow * 0.85} ${arrow},0 ${-arrow},${arrow * 0.85}`}
            transform={`translate(${((ax + bx) / 2).toFixed(1)} ${((ay + by) / 2).toFixed(1)}) rotate(${angle.toFixed(1)})`}
            fill={color}
            stroke={paint('#120a12')}
            strokeWidth="1.4"
          />
        </>
      )}
      {disconnected && (() => {
        const [x, y] = project([-180, -12, 0])
        return (
          <g data-outage>
            <circle cx={x} cy={y} r={15} fill={paint(DANGER)} opacity="0.2" className="rig-spark" />
            <path d={`M${x - 7} ${y - 7}l14 14M${x + 7} ${y - 7}l-14 14`} stroke={paint(DANGER)} strokeWidth="2.6" strokeLinecap="round" />
          </g>
        )
      })()}
    </g>
  )
}

// ---------------------------------------------------------------------------------------
// Tags and interaction
// ---------------------------------------------------------------------------------------

function Tag({ at, title, value, tone, badge }: { at: Vec3; title: string; value: string; tone: string; badge?: { text: string; tone: 'danger' | 'warning' } }) {
  const paint = usePaint()
  const [x, y] = project(at)
  return (
    <g transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} className="rig-tag" aria-hidden>
      <text textAnchor="middle" fontSize="13" fontWeight="500" fill={paint('#beafbe')} fontFamily="'Instrument Sans Variable', sans-serif">
        {title}
      </text>
      <text y={19} textAnchor="middle" fontSize="16" fontWeight="600" fill={tone} fontFamily="'Barlow Semi Condensed', 'Instrument Sans Variable', sans-serif" className="tabular">
        {value}
      </text>
      {badge && (
        <text y={36} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={badge.tone === 'danger' ? paint('#ff9aa6') : paint('#f6a874')}>
          {badge.text}
        </text>
      )}
    </g>
  )
}

function NodeHit({ id, label, selected, onSelect, dimmed }: { id: TwinNodeId; label: string; selected: boolean; onSelect: (id: TwinNodeId) => void; dimmed?: boolean }) {
  const paint = usePaint()
  const [x0, y0, x1, y1] = VOLUMES[id]
  const box = screenBox(VOLUMES[id])
  const footprint = points([[x0 - 6, y0 - 6, 0], [x1 + 6, y0 - 6, 0], [x1 + 6, y1 + 6, 0], [x0 - 6, y1 + 6, 0]])
  return (
    <g
      className="twin-node"
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={label}
      data-node={id}
      data-dimmed={dimmed ? 'true' : undefined}
      onClick={() => onSelect(id)}
      onKeyDown={(event) => activate(event, () => onSelect(id))}
    >
      <title>{label}</title>
      <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="transparent" />
      <polygon className="twin-node-ring" points={footprint} fill={selected ? 'var(--chart-select-fill)' : 'transparent'} stroke={selected ? paint(CYAN) : 'transparent'} strokeWidth={selected ? 2 : 0} strokeDasharray="6 4" />
    </g>
  )
}

// ---------------------------------------------------------------------------------------
// The rig
// ---------------------------------------------------------------------------------------


interface CampusRigProps {
  data: TwinHour | null
  maxKw: number
  animate: boolean
  /** Wide shows the asset tags; narrow (phones) leaves the numbers to the page around it. */
  layout?: 'wide' | 'narrow'
  /** Time of day for light and shadows, 0-24; defaults to the data's hour. */
  clock?: number
  selected?: TwinNodeId | null
  /** Moves the camera onto the selected asset instead of showing the whole site. */
  focus?: boolean
  /** Makes every asset a button. Without it the rig is an illustration (role img). */
  onSelect?: (id: TwinNodeId) => void
  /** Accessible name when used as an illustration. */
  label?: string
  className?: string
  children?: ReactNode
}

export function CampusRig({ data, maxKw, animate, layout = 'wide', clock, selected = null, focus = false, onSelect, label, className, children }: CampusRigProps) {
  const paint = usePaint()
  const uid = useId().replace(/:/g, '')
  const frame = parseViewBox(layout === 'narrow' ? RIG_VIEWBOX_NARROW : RIG_VIEWBOX)
  const camera = useCamera(focus && selected ? focusBox(screenBox(VOLUMES[selected]), frame, layout === 'narrow' ? 400 : 560) : frame, animate)
  const time = clock ?? data?.hour ?? 12
  const daylight = Math.max(0, Math.sin(((time - 6) / 12) * Math.PI))
  const sunAngle = ((time - 6) / 12) * Math.PI
  // Shadows fall away from the sun: long in the morning and evening, short at noon.
  const reach = daylight > 0.02 ? 0.25 + 0.55 * (1 - daylight) : 0.3
  const sun = { dx: Math.cos(sunAngle) * reach + 0.2, dy: -Math.cos(sunAngle) * reach + 0.35 }
  const flows = new Map(data?.flows.map((f) => [f.id, f]) ?? [])
  const lit = (served: number | null) => (served === null ? 0.6 : served / 100)
  const solarShare = data?.solar.availableKw != null && maxKw > 0 ? Math.min(1, (data.solar.usedKw ?? 0) / maxKw) * 1.6 : 0
  const curtailedShare = data && data.solar.availableKw && data.solar.curtailedKw ? Math.min(1, data.solar.curtailedKw / data.solar.availableKw) : 0
  const socShare = data?.battery.socEndKwh != null ? data.battery.socEndKwh / data.battery.capacityKwh : null
  const outage = data !== null && !data.gridAvailable
  const interactive = Boolean(onSelect && data)
  const wide = layout === 'wide'
  const shadowBoxes: Box5[] = [...CRITICAL, ...FLEXIBLE, ...BATTERY, [-330, -100, 54, 26, 22]]
  const night = 1 - daylight

  return (
    <svg
      viewBox={camera.join(' ')}
      data-camera={focus && selected ? selected : 'site'}
      className={className}
      role={interactive ? 'group' : 'img'}
      aria-label={interactive && data ? `Campus energy flows, ${formatHourRange(data.hour)}, ${data.view === 'optimized' ? 'with' : 'without'} GridWise` : label}
      data-layout={layout}
      preserveAspectRatio="xMidYMid meet"
    >
      <defs>
        <radialGradient id={`${uid}-sky`} cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor={daylight > 0.05 ? paint('#522b52') : paint('#2d182d')} stopOpacity={0.55 + 0.25 * daylight} />
          <stop offset="70%" stopColor={paint('#150b15')} stopOpacity="0.4" />
          <stop offset="100%" stopColor={paint('#0a070c')} stopOpacity="0" />
        </radialGradient>
        <radialGradient id="rig-bus-glow">
          <stop offset="0%" stopColor={paint(VOLT)} stopOpacity="0.45" />
          <stop offset="100%" stopColor={paint(VOLT)} stopOpacity="0" />
        </radialGradient>
        <pattern id="rig-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={paint('#1f121f')} opacity="0.55" />
          <line x1="0" y1="0" x2="0" y2="6" stroke={paint('#f2b544')} strokeWidth="1.4" opacity="0.8" />
        </pattern>
      </defs>
      {interactive && data && (
        <desc>
          {`Isometric campus: the substation, solar field and battery yard supply the switchyard; the switchyard supplies the essential and flexible buildings and the EV chargers. ` +
            (data.gridAvailable ? '' : 'There is a blackout this hour. ') +
            'Cable width and animation speed follow power.'}
        </desc>
      )}

      {/* Ambient light */}
      <rect x="0" y="-24" width="1240" height="744" fill={`url(#${uid}-sky)`} />

      {/* Site */}
      <polygon points={isoBox(SLAB.x0, SLAB.y0, SLAB.x1 - SLAB.x0, SLAB.y1 - SLAB.y0, SLAB.h).left} fill={paint('#150c15')} />
      <polygon points={isoBox(SLAB.x0, SLAB.y0, SLAB.x1 - SLAB.x0, SLAB.y1 - SLAB.y0, SLAB.h).right} fill={paint('#190f19')} />
      <polygon points={isoBox(SLAB.x0, SLAB.y0, SLAB.x1 - SLAB.x0, SLAB.y1 - SLAB.y0, SLAB.h).top} fill={paint('#1f111e')} stroke={paint('#3d283d')} strokeWidth="1" />
      {/* survey grid */}
      <path
        d={Array.from({ length: 12 }, (_, i) => SLAB.x0 + 30 + i * 56).map((v) => isoPath([[v, SLAB.y0, SLAB.h], [v, SLAB.y1, SLAB.h]])).join(' ') + ' ' + Array.from({ length: 12 }, (_, i) => SLAB.y0 + 30 + i * 58).map((v) => isoPath([[SLAB.x0, v, SLAB.h], [SLAB.x1, v, SLAB.h]])).join(' ')}
        stroke={paint('#332033')}
        strokeWidth="0.7"
        fill="none"
      />
      {ROADS.map(([x, y, w, d], i) => (
        <g key={i}>
          <polygon points={points([[x, y, SLAB.h], [x + w, y, SLAB.h], [x + w, y + d, SLAB.h], [x, y + d, SLAB.h]])} fill={paint('#221522')} stroke={paint('#372637')} strokeWidth="0.6" />
          <path d={w > d ? isoPath([[x, y + d / 2, SLAB.h], [x + w, y + d / 2, SLAB.h]]) : isoPath([[x + w / 2, y, SLAB.h], [x + w / 2, y + d, SLAB.h]])} stroke={paint('#5a405a')} strokeWidth="1" strokeDasharray="10 12" />
        </g>
      ))}

      {/* Shadows */}
      <g opacity={0.18 + 0.32 * daylight}>
        {shadowBoxes.map((b, i) => (
          <polygon key={i} points={shadow(b, sun)} fill={paint('#08060a')} />
        ))}
      </g>

      {/* Cable runs */}
      {(Object.keys(ROUTES) as FlowId[]).map((id) => (
        <FlowRun key={id} id={id} flow={flows.get(id)} maxKw={maxKw} animate={animate} />
      ))}

      {/* Assets, back to front */}
      <g data-asset="grid">
        <Substation outage={outage} />
      </g>
      <g data-asset="critical">
        {CRITICAL.map((b, i) => <Building key={i} box={b} lit={lit(data?.critical.servedPercent ?? null)} tone="critical" offset={i * 11} />)}
      </g>
      <g data-asset="flexible">
        {FLEXIBLE.map((b, i) => <Building key={i} box={b} lit={lit(data?.flexible.servedPercent ?? null)} tone="flexible" offset={i * 13} />)}
      </g>
      <g data-asset="bus">
        <Switchyard selected={selected === 'bus'} />
      </g>
      <g data-asset="battery">
        <BatteryYard socShare={socShare} mode={data?.battery.mode ?? null} />
      </g>
      <g data-asset="solar">
        <SolarField share={solarShare} curtailedShare={curtailedShare} daylight={daylight} />
      </g>
      <g data-asset="ev">
        <EvHub charging={flows.get('ev')?.state === 'active'} pluggedIn={data?.ev.pluggedIn ?? false} />
      </g>
      {TREES.map((t, i) => (
        <Tree key={i} at={t} />
      ))}

      {/* Night: the site darkens and lit windows read brighter */}
      <rect x="0" y="-24" width="1240" height="744" fill={paint('#09070b')} opacity={0.18 * night} pointerEvents="none" />

      {wide && data && <RigTags data={data} />}

      {interactive &&
        NODE_ORDER.map((id) => {
          const summary =
            id === 'bus'
              ? `Power hub: ${formatPower(data!.bus.supplyKw)} in and out. Show the energy balance`
              : `${cardModel(id, data!, false).summary}. Show details`
          return <NodeHit key={id} id={id} label={summary} selected={selected === id} onSelect={onSelect!} dimmed={id === 'grid' ? !data!.gridAvailable : undefined} />
        })}
      {children}
    </svg>
  )
}

function RigTags({ data }: { data: TwinHour }) {
  const paint = usePaint()
  const ids: AssetId[] = ['grid', 'critical', 'flexible', 'battery', 'solar', 'ev']
  const tone: Record<AssetId, string> = {
    grid: data.gridAvailable ? paint(ENERGY_COLORS.grid) : paint(DANGER),
    critical: paint('#f5ede3'),
    flexible: paint('#d8d3cb'),
    battery: paint(ENERGY_COLORS.battery),
    solar: paint(ENERGY_COLORS.solar),
    ev: paint(ENERGY_COLORS.ev),
  }
  return (
    <g>
      {ids.map((id) => {
        const card = cardModel(id, data, true)
        return <Tag key={id} at={TAGS[id]} title={card.title} value={card.value} tone={tone[id]} badge={card.badge} />
      })}
      <Tag at={TAGS.bus} title={formatHourRange(data.hour)} value={`Hub ${formatPower(data.bus.supplyKw)}`} tone={paint(VOLT)} />
    </g>
  )
}
