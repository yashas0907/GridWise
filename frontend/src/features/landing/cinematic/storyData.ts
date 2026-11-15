/**
 * The numbers the cinematic landing shows, read from two real backend runs: the normal day
 * (preset A) and the extended outage (preset C). Nothing is estimated; each value names its
 * source in the comment beside it.
 */
import type { OptimizationRunResponse } from '../../../api/types'
import type { ScheduleView } from '../../../domain/resilience'

export interface StoryNumbers {
  /** Highest hourly campus demand (buildings served + unserved + EV), optimized schedule. */
  demandPeakKw: number
  demandPeakHour: number
  /** Highest hourly solar used, and the day's solar energy used (optimized_metrics). */
  solarPeakKw: number
  solarDayKwh: number
  /** Peak grid import of the rule-based baseline (baseline_metrics). */
  baselinePeakKw: number
  optimizedPeakKw: number
  /** Battery inputs echoed by the backend (scenario.battery). */
  batteryKwh: number
  batteryKw: number
  /** Backend comparisons, optimized against baseline, as signed percent changes. */
  peakChangePct: number
  billChangePct: number
  carbonChangePct: number
  billOptimized: number
  billBaseline: number
  /** Outage scenario (preset C). */
  outageHours: number[]
  criticalServed: Record<ScheduleView, number | null>
  flexibleServed: Record<ScheduleView, number | null>
  batteryDuringOutageKwh: number
}

const pct = (baseline: number, optimized: number) => (baseline === 0 ? 0 : ((optimized - baseline) / Math.abs(baseline)) * 100)

export function storyNumbers(day: OptimizationRunResponse, outage: OptimizationRunResponse): StoryNumbers {
  const s = day.optimized_schedule
  const demand = s.critical_served_kw.map((v, h) => v + s.critical_unserved_kw[h] + s.flexible_served_kw[h] + s.flexible_unserved_kw[h] + s.ev_charge_kw[h])
  const demandPeakKw = Math.max(...demand)
  const b = day.baseline_metrics
  const o = day.optimized_metrics
  return {
    demandPeakKw,
    demandPeakHour: demand.indexOf(demandPeakKw),
    solarPeakKw: Math.max(...s.solar_used_kw),
    solarDayKwh: o.solar_utilized_kwh,
    baselinePeakKw: b.peak_grid_demand_kw,
    optimizedPeakKw: o.peak_grid_demand_kw,
    batteryKwh: day.scenario.battery.capacity_kwh,
    batteryKw: day.scenario.battery.max_discharge_kw,
    peakChangePct: pct(b.peak_grid_demand_kw, o.peak_grid_demand_kw),
    billChangePct: pct(b.total_billed_cost_inr, o.total_billed_cost_inr),
    carbonChangePct: pct(b.carbon_emissions_kg, o.carbon_emissions_kg),
    billOptimized: o.total_billed_cost_inr,
    billBaseline: b.total_billed_cost_inr,
    outageHours: outage.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h])),
    criticalServed: {
      optimized: outage.resilience.optimized.critical_load_served_percentage,
      baseline: outage.resilience.baseline.critical_load_served_percentage,
    },
    flexibleServed: {
      optimized: outage.resilience.optimized.flexible_load_served_percentage,
      baseline: outage.resilience.baseline.flexible_load_served_percentage,
    },
    batteryDuringOutageKwh: outage.resilience.optimized.battery_energy_delivered_during_outages_kwh,
  }
}

/** Which run, schedule and hour the 3D campus shows at a point of the scroll story (0..1). */
export interface StageState {
  run: 'day' | 'outage'
  view: ScheduleView
  hour: number
  scene: 0 | 1 | 2 | 3 | 4
}

/** Scene boundaries as fractions of the pinned story. */
export const SCENES = [0, 0.14, 0.38, 0.58, 0.82, 1] as const

export function stageAt(progress: number, outageHours: readonly number[]): StageState {
  const p = Math.min(1, Math.max(0, progress))
  if (p < SCENES[1]) return { run: 'day', view: 'optimized', hour: 20, scene: 0 }
  if (p < SCENES[2]) {
    // Sunrise to evening: the campus wakes, the panels light up, the evening peak arrives.
    const t = (p - SCENES[1]) / (SCENES[2] - SCENES[1])
    return { run: 'day', view: 'optimized', hour: Math.min(19, 6 + Math.floor(t * 14)), scene: 1 }
  }
  if (p < SCENES[3]) {
    // The evening peak, first as the baseline runs it, then as the optimizer plans it.
    const t = (p - SCENES[2]) / (SCENES[3] - SCENES[2])
    return { run: 'day', view: t < 0.5 ? 'baseline' : 'optimized', hour: 17, scene: 2 }
  }
  if (p < SCENES[4]) {
    const from = Math.max(0, (outageHours[0] ?? 14) - 1)
    const to = Math.min(23, (outageHours[outageHours.length - 1] ?? 21) + 1)
    const t = (p - SCENES[3]) / (SCENES[4] - SCENES[3])
    return { run: 'outage', view: 'optimized', hour: Math.min(to, from + Math.floor(t * (to - from + 1))), scene: 3 }
  }
  return { run: 'day', view: 'optimized', hour: 12, scene: 4 }
}
