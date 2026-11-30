/**
 * The dispatch board's data: each hour's energy balance split into what supplied the campus
 * (drawn above the axis) and what used it (below). Read straight from the backend schedule;
 * the backend's own balance (supply = use) is what makes the two halves mirror each other.
 */
import type { HourlySchedule, OptimizationRunResponse } from '../../api/types'
import { ENERGY_COLORS } from '../../domain/energy'
import type { ScheduleView } from '../../domain/resilience'

export interface Layer {
  key: string
  label: string
  color: string
  /** Hatched: available or wanted, but not delivered (curtailment, unserved demand). */
  hatch?: boolean
  values: (s: HourlySchedule) => number[]
}

export const SUPPLY: Layer[] = [
  { key: 'grid', label: 'From the grid', color: ENERGY_COLORS.grid, values: (s) => s.grid_import_kw },
  { key: 'solar', label: 'Solar', color: ENERGY_COLORS.solar, values: (s) => s.solar_used_kw },
  { key: 'discharge', label: 'From the battery', color: ENERGY_COLORS.battery, values: (s) => s.battery_discharge_kw },
  { key: 'curtailed', label: 'Solar wasted (not used)', color: ENERGY_COLORS.solar, hatch: true, values: (s) => s.solar_curtailed_kw },
]

export const USE: Layer[] = [
  { key: 'critical', label: 'Essential buildings', color: ENERGY_COLORS.critical, values: (s) => s.critical_served_kw },
  { key: 'flexible', label: 'Flexible buildings', color: ENERGY_COLORS.flexible, values: (s) => s.flexible_served_kw },
  { key: 'ev', label: 'EV charging', color: ENERGY_COLORS.ev, values: (s) => s.ev_charge_kw },
  { key: 'charge', label: 'Into the battery', color: ENERGY_COLORS.battery, values: (s) => s.battery_charge_kw },
  { key: 'criticalUnserved', label: 'Essential, without power', color: ENERGY_COLORS.unservedCritical, hatch: true, values: (s) => s.critical_unserved_kw },
  { key: 'flexibleUnserved', label: 'Flexible, paused', color: ENERGY_COLORS.unservedFlexible, hatch: true, values: (s) => s.flexible_unserved_kw },
]

export function scheduleOf(run: OptimizationRunResponse, view: ScheduleView): HourlySchedule {
  return view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
}

const stackTotal = (layers: Layer[], s: HourlySchedule, h: number) => layers.reduce((sum, layer) => sum + Math.max(0, layer.values(s)[h] ?? 0), 0)

/** One scale for both halves and both schedules, so a bar height means the same kW everywhere. */
export function dispatchScaleKw(run: OptimizationRunResponse): number {
  let max = run.scenario.grid.max_import_kw
  for (const s of [run.optimized_schedule, run.baseline_schedule]) {
    for (let h = 0; h < 24; h++) max = Math.max(max, stackTotal(SUPPLY, s, h), stackTotal(USE, s, h))
  }
  return niceCeil(max)
}

/** The next round axis value at or above v (100, 150, 200, 250, 300, 400, 500, ...). */
export function niceCeil(v: number): number {
  if (v <= 0) return 1
  const mag = 10 ** Math.floor(Math.log10(v))
  for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (step * mag >= v) return step * mag
  return 10 * mag
}

/** Stacked segments [y0, y1] in kW for every layer in one hour, starting at zero. */
export function stack(layers: Layer[], s: HourlySchedule, h: number): Array<{ layer: Layer; from: number; to: number }> {
  let base = 0
  return layers.map((layer) => {
    const v = Math.max(0, layer.values(s)[h] ?? 0)
    const seg = { layer, from: base, to: base + v }
    base += v
    return seg
  })
}
