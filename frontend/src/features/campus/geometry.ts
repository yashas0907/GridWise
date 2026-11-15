/** Camera geometry of the campus rig: the site frame, asset volumes and focus boxes. */
import type { TwinNodeId } from '../../domain/twin'
import { project, type Vec3 } from './iso'
import { focusBox, parseViewBox } from './useCamera'

export const RIG_VIEWBOX = '0 -24 1240 744'
/** Phones: the equipment itself, without the site's empty corners. */
export const RIG_VIEWBOX_NARROW = '270 0 760 630'
export const RIG_SITE_VIEWBOX = RIG_VIEWBOX

/** Hit and highlight volumes per node: [x0, y0, x1, y1, height]. */
export const VOLUMES: Record<TwinNodeId, readonly [number, number, number, number, number]> = {
  grid: [-345, -112, -246, -14, 150],
  critical: [-188, -346, -36, -214, 108],
  flexible: [0, -338, 156, -208, 92],
  battery: [208, -56, 298, 66, 40],
  solar: [-72, 158, 128, 296, 16],
  ev: [190, 104, 304, 186, 34],
  bus: [-44, -44, 44, 44, 14],
}

export function screenBox([x0, y0, x1, y1, h]: readonly [number, number, number, number, number]) {
  const corners: Vec3[] = [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0], [x0, y0, h], [x1, y0, h], [x1, y1, h], [x0, y1, h]]
  const pts = corners.map(project)
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
}

/** The camera box that frames one asset, as a viewBox string (for scroll-driven scenes). */
export function rigFocusViewBox(id: TwinNodeId, layout: 'wide' | 'narrow' = 'wide', minWidth = 560): string {
  return focusBox(screenBox(VOLUMES[id]), parseViewBox(layout === 'narrow' ? RIG_VIEWBOX_NARROW : RIG_VIEWBOX), minWidth).join(' ')
}
