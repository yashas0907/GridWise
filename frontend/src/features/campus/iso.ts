/**
 * Isometric projection for the campus illustration. World units are drawn 1:1; x runs to the
 * lower right of the screen, y to the lower left and z straight up.
 */
export const ISO_ORIGIN = { x: 600, y: 372 }
const COS = 0.866
const SIN = 0.5

export type Vec3 = readonly [number, number, number]

export function project([x, y, z]: Vec3): [number, number] {
  return [ISO_ORIGIN.x + (x - y) * COS, ISO_ORIGIN.y + (x + y) * SIN - z]
}

export function points(vertices: Vec3[]): string {
  return vertices.map((v) => project(v).map((n) => n.toFixed(1)).join(',')).join(' ')
}

/** The three visible faces of a box standing on the ground at (x, y). */
export function isoBox(x: number, y: number, w: number, d: number, h: number) {
  return {
    top: points([[x, y, h], [x + w, y, h], [x + w, y + d, h], [x, y + d, h]]),
    right: points([[x + w, y, 0], [x + w, y + d, 0], [x + w, y + d, h], [x + w, y, h]]),
    left: points([[x, y + d, 0], [x + w, y + d, 0], [x + w, y + d, h], [x, y + d, h]]),
  }
}

/** A polyline through world points, as an SVG path. */
export function isoPath(vertices: Vec3[]): string {
  return vertices.map((v, i) => `${i === 0 ? 'M' : 'L'}${project(v).map((n) => n.toFixed(1)).join(' ')}`).join(' ')
}
