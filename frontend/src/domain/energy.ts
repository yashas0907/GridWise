/**
 * Energy palette for charts and SVG, as CSS variables so every chart follows the theme
 * (light, dark, or the campus viewport). A test checks each variable exists in index.css.
 */
export const ENERGY_COLORS = {
  grid: 'var(--color-energy-grid)',
  solar: 'var(--color-energy-solar)',
  battery: 'var(--color-energy-battery)',
  ev: 'var(--color-energy-ev)',
  critical: 'var(--color-energy-critical)',
  flexible: 'var(--color-energy-flexible)',
  unservedCritical: 'var(--color-energy-unserved-critical)',
  unservedFlexible: 'var(--color-energy-unserved-flexible)',
} as const

/**
 * The same palette for the dark viewport onto the campus (the `.viewport` tokens in
 * index.css): brighter values that read on the night-lit site.
 */
export const VIEWPORT_COLORS = {
  grid: '#57bdb2',
  solar: '#f2b544',
  battery: '#a98bf2',
  ev: '#e58bcf',
  critical: '#f5ede3',
  flexible: '#8e8191',
  unservedCritical: '#ff5468',
  unservedFlexible: '#f0814a',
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
  axis: 'var(--chart-label)',
  gridLine: 'var(--chart-rule)',
  cursor: 'var(--chart-axis)',
  /** The selected hour: ink (interaction), not an energy series. */
  selection: 'var(--color-fg)',
  tariff: 'var(--chart-baseline)',
} as const
