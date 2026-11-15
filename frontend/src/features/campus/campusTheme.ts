/**
 * The campus (2D map and 3D scene) follows the app theme.
 *
 * Every campus colour is written once, as its dark-theme value. `paint` returns it unchanged in
 * the dark theme and returns its light-theme counterpart otherwise:
 *  - energy and status colours map to the light palette's campus variants (deep enough to read
 *    on a light site, vivid enough to stay distinct from each other);
 *  - materials (ground, roads, facades, roofs, metal) invert their lightness around the site, so
 *    what stood out from a dark ground still stands out, darker, from a light ground;
 *  - vegetation, warm glows and bright highlights keep their colour.
 *
 * The landing always shows the night campus: it pins the theme with CampusThemeContext.
 */
import { createContext, useCallback, useContext } from 'react'
import { useTheme, type Theme } from '../../app/theme'

/** A fixed campus theme (the landing pins 'dark'); null follows the app theme. */
export const CampusThemeContext = createContext<Theme | null>(null)

/** Dark campus colour → light campus colour, for every energy and status colour. */
const LIGHT_ENERGY: Record<string, string> = {
  '#57bdb2': '#0e877b', // grid
  '#f2b544': '#c98a12', // solar
  '#a98bf2': '#6a4bd0', // battery
  '#e58bcf': '#b8338e', // EV
  '#b2d86b': '#4f8a1a', // optimized, charging, switchyard
  '#f0814a': '#cc5f26', // caution, flexible unserved
  '#ff5468': '#d02a46', // outage, critical unserved
  '#ff9aa6': '#c23a52', // outage text
  '#f6a874': '#b8561f', // caution text
  '#8e8191': '#7a6d7d', // flexible, baseline
  '#f5ede3': '#3a2d3d', // campus bus, critical load, selection
  '#cec2b8': '#4e4251', // muted text
  '#a99c94': '#665967', // subtle text
  '#d8d3cb': '#5f5262', // flexible-load label
  // 2D buildings: facades step from left (shade) to roof (light) so the blocks read as solid
  // forms on a light site; served windows are warm glass, unserved windows dark.
  '#261526': '#8f7d8c',
  '#351e35': '#a896a4',
  '#442844': '#c4b5c1',
  '#4e334e': '#7d6a7a',
  '#6c476c': '#8f7b8c',
  '#392139': '#b3a3b0',
  '#5f3d5f': '#8a7587',
  '#593659': '#a08c9c',
  '#422742': '#8c7889',
  '#f7f2eb': '#f4d48f',
  '#e0d9d0': '#e9cf9c',
  '#1d101d': '#46374a',
  // 3D switchyard pad
  '#13261f': '#b9c7b0',
}

function hexToHsl(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const r = parseInt(h.slice(0, 2), 16) / 255
  const g = parseInt(h.slice(2, 4), 16) / 255
  const b = parseInt(h.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [hue * 60, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12
  const a = s * Math.min(l, 1 - l)
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0')
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`
}

const cache = new Map<string, string>()

/** The light-theme counterpart of a dark campus colour (pure, cached). */
export function lightCampusColor(dark: string): string {
  const key = dark.toLowerCase()
  if (!/^#[0-9a-f]{6}$/.test(key)) return dark
  const known = cache.get(key)
  if (known) return known
  let out = LIGHT_ENERGY[key]
  if (!out) {
    const [h, s, l] = hexToHsl(key)
    const vegetation = h >= 80 && h <= 175 && s > 0.2
    const warm = h >= 15 && h <= 60 && s > 0.35
    if (l >= 0.8 || vegetation || warm) out = key
    else out = hslToHex(h, s * 0.6, Math.min(0.94, Math.max(0.3, 0.93 - (l - 0.06) * 1.7)))
  }
  cache.set(key, out)
  return out
}

export function paintFor(theme: Theme) {
  return theme === 'dark' ? (hex: string) => hex : lightCampusColor
}

/** The campus theme in effect here: pinned by a provider, otherwise the app theme. */
export function useCampusTheme(): Theme {
  const pinned = useContext(CampusThemeContext)
  const { theme } = useTheme()
  return pinned ?? theme
}

/** Returns the colour function for the campus theme in effect. */
export function usePaint() {
  const theme = useCampusTheme()
  return useCallback((hex: string) => paintFor(theme)(hex), [theme])
}
