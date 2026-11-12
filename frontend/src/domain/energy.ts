/**
 * Energy palette for charts and SVG (Recharts needs literal colours). These values must
 * match the --color-energy-* tokens in src/index.css; a test checks that they do.
 */
export const ENERGY_COLORS = {
  grid: '#60a5fa',
  solar: '#fbbf24',
  battery: '#a78bfa',
  ev: '#22d3ee',
  critical: '#e6edf7',
  flexible: '#94a3b8',
  unservedCritical: '#f87171',
  unservedFlexible: '#fb923c',
} as const

export type EnergyKey = keyof typeof ENERGY_COLORS

/** Maps each palette key to its CSS token name. */
export const ENERGY_TOKENS: Record<EnergyKey, string> = {
  grid: '--color-energy-grid',
  solar: '--color-energy-solar',
  battery: '--color-energy-battery',
  ev: '--color-energy-ev',
  critical: '--color-energy-critical',
  flexible: '--color-energy-flexible',
  unservedCritical: '--color-energy-unserved-critical',
  unservedFlexible: '--color-energy-unserved-flexible',
}

/** Chart chrome colours (axes, grid lines, tooltips). */
export const CHART_COLORS = {
  axis: '#8090a6',
  gridLine: 'rgba(148, 163, 184, 0.10)',
  cursor: 'rgba(34, 211, 238, 0.35)',
  /** The selected hour: brand cyan (interaction), not an energy series. */
  selection: '#22d3ee',
  tariff: '#9aa8bf',
} as const
