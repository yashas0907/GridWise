/**
 * Daily energy flows for the Sankey, summed from the hourly schedule (1-hour steps, so kW sums
 * are kWh). Energy flows into and out of the campus bus only: the backend balances supply and
 * use each hour but never assigns a source to a load, so neither does the diagram.
 */
import type { OptimizationRunResponse } from '../../../api/types'
import type { ScheduleView } from '../../../domain/resilience'

const total = (values: readonly number[]) => values.reduce((sum, v) => sum + Math.max(0, v), 0)

export interface DailyFlows {
  grid: number
  solarUsed: number
  solarCurtailed: number
  discharge: number
  critical: number
  flexible: number
  ev: number
  charge: number
  criticalUnserved: number
  flexibleUnserved: number
  /** Supply into the bus, equal to use out of it within the backend's tolerance. */
  bus: number
}

export function dailyFlows(run: OptimizationRunResponse, view: ScheduleView): DailyFlows {
  const s = view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
  const f = {
    grid: total(s.grid_import_kw),
    solarUsed: total(s.solar_used_kw),
    solarCurtailed: total(s.solar_curtailed_kw),
    discharge: total(s.battery_discharge_kw),
    critical: total(s.critical_served_kw),
    flexible: total(s.flexible_served_kw),
    ev: total(s.ev_charge_kw),
    charge: total(s.battery_charge_kw),
    criticalUnserved: total(s.critical_unserved_kw),
    flexibleUnserved: total(s.flexible_unserved_kw),
  }
  return { ...f, bus: f.grid + f.solarUsed + f.discharge }
}

/** Grid import of one schedule, largest hour first: a load duration curve of the day. */
export function durationCurve(values: readonly number[]): number[] {
  return [...values].sort((a, b) => b - a)
}

/** Hours in which grid import is at or above a share of the day's peak. */
export function hoursAbove(values: readonly number[], share: number): number {
  const peak = Math.max(...values)
  return peak <= 0 ? 0 : values.filter((v) => v >= peak * share - 1e-9).length
}
