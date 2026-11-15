/**
 * The landing story, written from real optimization results. Every number in it is read from
 * a backend response; the wording describes what the schedule shows, never why the solver
 * chose it (the solver reports no reasons).
 */
import type { OptimizationRunResponse } from '../../api/types'
import { formatEnergy, formatHour, formatHourSpans, formatInr, formatPercent, formatPower } from '../../domain/format'

const FLOW = 0.05

export interface Beat {
  id: string
  /** First and last hour (inclusive) the beat describes. */
  from: number
  to: number
  title: string
  body: string
}

const hoursWhere = (values: readonly number[], test: (v: number, h: number) => boolean) =>
  values.flatMap((v, h) => (test(v, h) ? [h] : []))

/** Four beats through the optimized day: night charging, solar, evening, end of day. */
export function dayBeats(run: OptimizationRunResponse): Beat[] {
  const s = run.optimized_schedule
  const tariff = run.scenario.tariff_inr_per_kwh
  const beats: Beat[] = []

  const nightCharge = hoursWhere(s.battery_charge_kw, (kw, h) => kw > FLOW && h < 8)
  const cheapest = Math.min(...tariff)
  const strongest = nightCharge.reduce<number | null>((best, h) => (best === null || s.battery_charge_kw[h] > s.battery_charge_kw[best] ? h : best), null)
  beats.push({
    id: 'night',
    from: 0,
    to: 6,
    title: 'Night: the grid carries the campus',
    body:
      strongest !== null
        ? `At ${formatHour(strongest)} the battery charges at ${formatPower(s.battery_charge_kw[strongest])}. The tariff that hour is ${formatInr(tariff[strongest], 2)}/kWh${tariff[strongest] === cheapest ? ', the lowest of the day' : ''}.`
        : `The grid supplies the campus overnight at ${formatInr(tariff[0], 2)}/kWh.`,
  })

  const peakSolarHour = s.solar_used_kw.reduce((best, kw, h) => (kw > s.solar_used_kw[best] ? h : best), 0)
  const share = run.optimized_metrics.solar_share_of_consumption
  beats.push({
    id: 'solar',
    from: 7,
    to: 14,
    title: 'Day: solar comes online',
    body: `Solar output peaks at ${formatPower(s.solar_used_kw[peakSolarHour])} at ${formatHour(peakSolarHour)}${share !== null ? `. Over the whole day it covers ${formatPercent(share * 100)} of what the campus uses` : ''}.`,
  })

  const evening = hoursWhere(s.battery_discharge_kw, (kw, h) => kw > FLOW && h >= 12)
  const peak = run.optimized_metrics.peak_grid_demand_kw
  const holds = evening.length > 0 && evening.every((h) => Math.abs(s.grid_import_kw[h] - peak) < 0.01 || !run.scenario.grid.availability[h])
  beats.push({
    id: 'evening',
    from: 15,
    to: 21,
    title: 'Evening: the battery meets the peak',
    body:
      evening.length > 0
        ? holds
          ? `The battery discharges ${formatHourSpans(evening)}, while grid import holds flat at ${formatPower(peak)}, the day’s highest level.`
          : `The battery discharges ${formatHourSpans(evening)}. Grid import peaks at ${formatPower(peak)}.`
        : `Grid import peaks at ${formatPower(peak)}.`,
  })

  beats.push({
    id: 'close',
    from: 22,
    to: 23,
    title: 'Late night: ready for tomorrow',
    body: `The battery ends the day with ${formatEnergy(run.optimized_metrics.battery_final_soc_kwh, 0)} stored; the plan requires at least ${formatEnergy(run.solver.terminal_soc_floor_kwh, 0)}.`,
  })
  return beats
}

export function beatAt(beats: Beat[], hour: number): Beat {
  return beats.find((beat) => hour >= beat.from && hour <= beat.to) ?? beats[beats.length - 1]
}

export interface Change {
  label: string
  baseline: string
  optimized: string
  /** Signed relative change, e.g. "−24.6%". */
  delta: string
  better: boolean | null
  note?: string
}

const relative = (baseline: number, optimized: number) => (baseline === 0 ? 0 : ((optimized - baseline) / baseline) * 100)
const signed = (pct: number) => `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(1)}%`

/** Baseline against optimized for the reveal: the grid-import curves and three results. */
export function revealData(run: OptimizationRunResponse) {
  const b = run.baseline_metrics
  const o = run.optimized_metrics
  const peakHour = (series: readonly number[]) => series.reduce((best, v, h) => (v > series[best] ? h : best), 0)
  const changes: Change[] = [
    {
      label: 'Peak grid demand',
      baseline: formatPower(b.peak_grid_demand_kw),
      optimized: formatPower(o.peak_grid_demand_kw),
      delta: signed(relative(b.peak_grid_demand_kw, o.peak_grid_demand_kw)),
      better: o.peak_grid_demand_kw < b.peak_grid_demand_kw - FLOW,
    },
    {
      label: 'Total billed cost',
      baseline: formatInr(b.total_billed_cost_inr),
      optimized: formatInr(o.total_billed_cost_inr),
      delta: signed(relative(b.total_billed_cost_inr, o.total_billed_cost_inr)),
      better: o.total_billed_cost_inr < b.total_billed_cost_inr,
    },
    {
      label: 'Carbon emissions',
      baseline: `${Math.round(b.carbon_emissions_kg).toLocaleString('en-IN')} kg`,
      optimized: `${Math.round(o.carbon_emissions_kg).toLocaleString('en-IN')} kg`,
      delta: signed(relative(b.carbon_emissions_kg, o.carbon_emissions_kg)),
      better: Math.abs(relative(b.carbon_emissions_kg, o.carbon_emissions_kg)) < 0.05 ? null : o.carbon_emissions_kg < b.carbon_emissions_kg,
      note:
        o.carbon_emissions_kg > b.carbon_emissions_kg
          ? 'Slightly higher: the battery cycles more, and every cycle loses some energy that the grid replaces.'
          : undefined,
    },
  ]
  return {
    baseline: run.baseline_schedule.grid_import_kw,
    optimized: run.optimized_schedule.grid_import_kw,
    baselinePeakHour: peakHour(run.baseline_schedule.grid_import_kw),
    optimizedPeak: o.peak_grid_demand_kw,
    baselinePeak: b.peak_grid_demand_kw,
    plateauHours: hoursWhere(run.optimized_schedule.grid_import_kw, (v) => Math.abs(v - o.peak_grid_demand_kw) < 0.01).length,
    baselineFeasible: run.baseline_feasible,
    changes,
  }
}

/** The outage story: when the grid is down, and how each schedule served critical load. */
export function blackoutData(run: OptimizationRunResponse) {
  const outage = hoursWhere(run.scenario.grid.availability.map((up) => (up ? 0 : 1)), (v) => v === 1)
  const cumulative = (values: readonly number[]) => values.reduce<number[]>((acc, v) => [...acc, (acc.at(-1) ?? 0) + v], [])
  const rb = run.resilience.baseline
  const ro = run.resilience.optimized
  return {
    outage,
    outageLabel: outage.length > 0 ? formatHourSpans(outage) : 'none',
    criticalUnservedByHour: {
      baseline: cumulative(run.baseline_schedule.critical_unserved_kw),
      optimized: cumulative(run.optimized_schedule.critical_unserved_kw),
    },
    criticalServed: { baseline: rb.critical_load_served_percentage, optimized: ro.critical_load_served_percentage },
    criticalUnserved: { baseline: rb.unserved_critical_energy_kwh, optimized: ro.unserved_critical_energy_kwh },
    flexibleUnserved: { baseline: rb.unserved_flexible_energy_kwh, optimized: ro.unserved_flexible_energy_kwh },
    batteryDuringOutage: { baseline: rb.battery_energy_delivered_during_outages_kwh, optimized: ro.battery_energy_delivered_during_outages_kwh },
  }
}

/** Smooth SVG path through hourly values (step-free, for the reveal chart). */
export function seriesPath(values: readonly number[], width: number, height: number, max: number): string {
  const x = (h: number) => (h / (values.length - 1)) * width
  const y = (v: number) => height - (v / max) * height
  return values.map((v, h) => `${h === 0 ? 'M' : 'L'}${x(h).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
}
