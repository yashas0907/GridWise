/**
 * Geometry of the twin's two layouts, in SVG viewBox units.
 *
 * Wide: sources on the left, the campus bus as a vertical bar in the centre, the battery
 * below it, the loads on the right.
 * Narrow (phones): the same diagram reorganised rather than shrunk. Supply (grid, solar,
 * battery) sits above a horizontal bus and the loads below it, so every label stays at a
 * readable size on a 375 px screen.
 */
import type { FlowId, TwinNodeId } from '../../domain/twin'

export interface Box {
  cx: number
  cy: number
  w: number
  h: number
}

export interface Edge {
  /** Where the link meets the node card. */
  node: readonly [number, number]
  /** Where the link meets the bus. */
  bus: readonly [number, number]
}

export interface TwinLayout {
  name: 'wide' | 'narrow'
  width: number
  height: number
  compact: boolean
  nodes: Record<Exclude<TwinNodeId, 'bus'>, Box>
  bus: { x: number; y: number; w: number; h: number; label: readonly [number, number] }
  edges: Record<FlowId, Edge>
  /** Stroke width range for flows, from the smallest visible flow to the largest in the run. */
  stroke: { min: number; max: number }
  font: { title: number; value: number; line: number }
}

export const WIDE: TwinLayout = {
  name: 'wide',
  width: 1000,
  height: 580,
  compact: false,
  nodes: {
    grid: { cx: 150, cy: 150, w: 240, h: 116 },
    solar: { cx: 150, cy: 330, w: 240, h: 116 },
    critical: { cx: 850, cy: 110, w: 240, h: 116 },
    flexible: { cx: 850, cy: 240, w: 240, h: 116 },
    ev: { cx: 850, cy: 370, w: 240, h: 116 },
    battery: { cx: 500, cy: 505, w: 260, h: 116 },
  },
  bus: { x: 493, y: 92, w: 14, h: 296, label: [500, 66] },
  edges: {
    grid: { node: [270, 150], bus: [493, 150] },
    solar: { node: [270, 330], bus: [493, 330] },
    critical: { node: [730, 110], bus: [507, 110] },
    flexible: { node: [730, 240], bus: [507, 240] },
    ev: { node: [730, 370], bus: [507, 370] },
    battery: { node: [500, 447], bus: [500, 388] },
  },
  stroke: { min: 2.5, max: 18 },
  font: { title: 15, value: 26, line: 14 },
}

export const NARROW: TwinLayout = {
  name: 'narrow',
  width: 360,
  height: 404,
  compact: true,
  nodes: {
    grid: { cx: 62, cy: 62, w: 112, h: 112 },
    solar: { cx: 180, cy: 62, w: 112, h: 112 },
    battery: { cx: 298, cy: 62, w: 112, h: 112 },
    critical: { cx: 62, cy: 342, w: 112, h: 112 },
    flexible: { cx: 180, cy: 342, w: 112, h: 112 },
    ev: { cx: 298, cy: 342, w: 112, h: 112 },
  },
  bus: { x: 40, y: 196, w: 280, h: 10, label: [121, 186] },
  edges: {
    grid: { node: [62, 118], bus: [62, 196] },
    solar: { node: [180, 118], bus: [180, 196] },
    battery: { node: [298, 118], bus: [298, 196] },
    critical: { node: [62, 286], bus: [62, 206] },
    flexible: { node: [180, 286], bus: [180, 206] },
    ev: { node: [298, 286], bus: [298, 206] },
  },
  stroke: { min: 1.5, max: 10 },
  font: { title: 10.5, value: 15, line: 10 },
}

/** The wide layout needs this much width to keep its labels readable. */
export const WIDE_LAYOUT_QUERY = '(min-width: 768px)'
