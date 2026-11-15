/**
 * Geometry and textures for the 3D campus. World units match the 2D rig's site plan
 * (x to the lower right, y to the lower left, z up); `w3` maps them into three.js space.
 */
import * as THREE from 'three'
import type { FlowId, TwinNodeId } from '../../domain/twin'

export const S = 0.05

/** Site-plan point (x, y, z) to three.js (x, up, z). */
export function w3(x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3(x * S, z * S, y * S)
}

export type Box5 = readonly [number, number, number, number, number]

export const SLAB = { x0: -350, y0: -390, x1: 330, y1: 320 }
export const ROADS: Array<[number, number, number, number]> = [
  [-350, -178, 680, 24],
  [160, -390, 24, 710],
]
export const TREES: Array<[number, number, number]> = [
  [-320, 120, 1], [-290, 190, 0.8], [-250, 260, 1.1], [-205, 300, 0.9], [-330, 270, 0.9],
  [230, -330, 1], [290, -270, 0.8], [260, -210, 1.1], [300, -350, 0.9],
  [-110, -120, 0.7], [-60, -110, 0.8], [230, 270, 1], [290, 240, 0.8], [60, -110, 0.7],
]
export const CRITICAL: Box5[] = [
  [-182, -340, 72, 58, 104],
  [-100, -336, 58, 54, 70],
  [-180, -270, 54, 50, 48],
]
export const FLEXIBLE: Box5[] = [
  [6, -332, 78, 58, 60],
  [96, -320, 54, 52, 88],
  [20, -262, 62, 48, 40],
]
export const BATTERY: Box5[] = [0, 1, 2].map((i) => [216, -48 + i * 36, 76, 26, 30] as const)
export const SOLAR_PANELS = Array.from({ length: 20 }, (_, i) => ({ x: -66 + (i % 4) * 46, y: 166 + Math.floor(i / 4) * 26 }))

/** Cable runs, node -> switchyard, as in the 2D rig. */
export const ROUTES: Record<FlowId, Array<[number, number]>> = {
  grid: [[-286, -40], [-286, -12], [-36, -12]],
  critical: [[-128, -214], [-12, -214], [-12, -36]],
  flexible: [[64, -206], [16, -206], [16, -36]],
  battery: [[208, 6], [36, 6]],
  solar: [[30, 150], [-14, 150], [-14, 36]],
  ev: [[218, 118], [14, 118], [14, 36]],
}

/** Footprint and height of each selectable asset: [x0, y0, x1, y1, height]. */
export const VOLUMES: Record<TwinNodeId, Box5> = {
  grid: [-345, -112, -246, -14, 150],
  critical: [-188, -346, -36, -214, 108],
  flexible: [0, -338, 156, -208, 92],
  battery: [208, -56, 298, 66, 40],
  solar: [-72, 158, 128, 296, 16],
  ev: [190, 104, 304, 186, 34],
  bus: [-44, -44, 44, 44, 14],
}

/** Centre and size of an asset in three.js space. */
export function assetFrame(id: TwinNodeId) {
  const [x0, y0, x1, y1, h] = VOLUMES[id]
  const center = w3((x0 + x1) / 2, (y0 + y1) / 2, h / 2)
  const size = Math.max(x1 - x0, y1 - y0, h) * S
  return { center, size, radius: (Math.max(x1 - x0, y1 - y0) / 2) * S * 1.15 }
}

/** A polyline with cumulative lengths, for placing energy pulses along a cable. */
export function cablePath(points: Array<[number, number]>, height = 0.45) {
  const pts = points.map(([x, y]) => new THREE.Vector3(x * S, height, y * S))
  const lengths = [0]
  for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1] + pts[i].distanceTo(pts[i - 1]))
  const total = lengths[lengths.length - 1]
  return {
    pts,
    total,
    /** Point at fraction t (0..1) of the way from the asset to the switchyard. */
    at(t: number, out: THREE.Vector3) {
      const d = Math.min(Math.max(t, 0), 1) * total
      let i = 1
      while (i < lengths.length - 1 && lengths[i] < d) i++
      const seg = lengths[i] - lengths[i - 1] || 1
      return out.copy(pts[i - 1]).lerp(pts[i], (d - lengths[i - 1]) / seg)
    },
  }
}

/** Window grid used as an emissive map: lit windows glow, the facade stays dark. */
export function windowTexture(cols: number, rows: number, seed: number): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, c.width, c.height)
  const cw = c.width / cols
  const rh = c.height / rows
  let r = seed
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      r = (r * 9301 + 49297) % 233280
      const v = 0.55 + 0.45 * (r / 233280)
      g.fillStyle = `rgba(255, 226, 170, ${v})`
      g.fillRect(x * cw + cw * 0.22, y * rh + rh * 0.28, cw * 0.56, rh * 0.44)
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** A floating label drawn on a canvas, used as a sprite that always faces the camera. */
export function labelTexture(title: string, value: string, color: string, badge?: string, theme: 'dark' | 'light' = 'dark'): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 176
  const g = c.getContext('2d')!
  g.clearRect(0, 0, c.width, c.height)
  g.fillStyle = theme === 'dark' ? 'rgba(6, 10, 18, 0.72)' : 'rgba(255, 252, 247, 0.9)'
  const w = 380
  roundRect(g, (c.width - w) / 2, 8, w, badge ? 156 : 124, 14)
  g.fill()
  g.textAlign = 'center'
  g.fillStyle = theme === 'dark' ? '#beafbe' : '#4e4251'
  g.font = theme === 'dark' ? '500 34px "Instrument Sans Variable", "Segoe UI", sans-serif' : '600 36px "Instrument Sans Variable", "Segoe UI", sans-serif'
  g.fillText(title, c.width / 2, 50)
  g.fillStyle = color
  // On a light plate, thin text averages away when the label is drawn small: one weight heavier.
  g.font = theme === 'dark' ? '600 48px "Barlow Semi Condensed", "Instrument Sans Variable", "Segoe UI", sans-serif' : '700 52px "Barlow Semi Condensed", "Instrument Sans Variable", "Segoe UI", sans-serif'
  g.fillText(value, c.width / 2, 104)
  if (badge) {
    g.fillStyle = theme === 'dark' ? '#ff9aa6' : '#c23a52'
    g.font = '600 30px "Instrument Sans Variable", "Segoe UI", sans-serif'
    g.fillText(badge, c.width / 2, 146)
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath()
  g.moveTo(x + r, y)
  g.arcTo(x + w, y, x + w, y + h, r)
  g.arcTo(x + w, y + h, x, y + h, r)
  g.arcTo(x, y + h, x, y, r)
  g.arcTo(x, y, x + w, y, r)
  g.closePath()
}
