/**
 * Pure transforms from a backend optimization response into what the Resilience Center
 * draws. Nothing here invents a value: every number is read from, or summed directly over,
 * arrays the backend returned.
 */
import type { CampusScenario, OptimizationRunResponse, PresetSummary, Verdict } from '../api/types'
import { formatEnergy, formatHourSpans, formatInr } from './format'

export type ScheduleView = 'optimized' | 'baseline'

function schedule(run: OptimizationRunResponse, view: ScheduleView) {
  return view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
}

/** One hour of load service for one schedule (all kW, i.e. kWh over the hour). */
export interface LoadServiceRow {
  hour: number
  criticalServed: number
  criticalUnserved: number
  flexibleServed: number
  flexibleUnserved: number
  evCharge: number
  gridAvailable: boolean
}

export function loadServiceRows(run: OptimizationRunResponse, view: ScheduleView): LoadServiceRow[] {
  const s = schedule(run, view)
  const availability = run.scenario.grid.availability
  return s.critical_served_kw.map((criticalServed, hour) => ({
    hour,
    criticalServed,
    criticalUnserved: s.critical_unserved_kw[hour],
    flexibleServed: s.flexible_served_kw[hour],
    flexibleUnserved: s.flexible_unserved_kw[hour],
    evCharge: s.ev_charge_kw[hour],
    gridAvailable: availability[hour],
  }))
}

/** One hour of battery and grid behaviour for one schedule. */
export interface BatteryRow {
  hour: number
  /** State of charge at the END of the hour (kWh), as the backend reports it. */
  socKwh: number
  /** Discharge is drawn upwards (supplying the campus), charging downwards. */
  dischargeKw: number
  chargeKw: number
  gridImportKw: number
  gridAvailable: boolean
}

export function batteryRows(run: OptimizationRunResponse, view: ScheduleView): BatteryRow[] {
  const s = schedule(run, view)
  const availability = run.scenario.grid.availability
  return s.battery_soc_kwh.map((socKwh, hour) => ({
    hour,
    socKwh,
    dischargeKw: s.battery_discharge_kw[hour],
    chargeKw: -s.battery_charge_kw[hour],
    gridImportKw: s.grid_import_kw[hour],
    gridAvailable: availability[hour],
  }))
}

export interface HourSpan {
  start: number
  /** Exclusive end hour (the span covers start..end-1). */
  end: number
}

/** Contiguous runs of true values, e.g. outage hours [14..21] -> [{start: 14, end: 22}]. */
export function spans(flags: readonly boolean[]): HourSpan[] {
  const result: HourSpan[] = []
  let start: number | null = null
  flags.forEach((flag, hour) => {
    if (flag && start === null) start = hour
    if (!flag && start !== null) {
      result.push({ start, end: hour })
      start = null
    }
  })
  if (start !== null) result.push({ start, end: flags.length })
  return result
}

export function outageFlags(scenario: Pick<CampusScenario, 'grid'>): boolean[] {
  return scenario.grid.availability.map((available) => !available)
}

export function solarReducedFlags(scenario: Pick<CampusScenario, 'solar_multiplier'>): boolean[] {
  return scenario.solar_multiplier.map((multiplier) => multiplier < 1)
}

/** Plain-language facts of a preset, taken only from the preset summary. */
export function presetFacts(preset: PresetSummary): { outage: string; solar: string } {
  const outageCount = preset.outage_hours.length
  const outage =
    outageCount === 0
      ? 'No blackout'
      : `${outageCount} h blackout, ${formatHourSpans(preset.outage_hours)}`
  const reduced = preset.solar_multiplier < 1 && preset.solar_multiplier_hours.length > 0
  const cut = Math.round((1 - preset.solar_multiplier) * 100)
  const when = preset.solar_multiplier_hours.length === 24 ? 'all day' : formatHourSpans(preset.solar_multiplier_hours)
  return { outage, solar: reduced ? `${cut}% less sun than expected, ${when}` : 'Normal sunshine' }
}

/** Splits "C - Extended grid failure" into a letter and a title; other names pass through. */
export function splitPresetName(name: string): { letter: string | null; title: string } {
  const match = /^([A-Z])\s+-\s+(.+)$/.exec(name)
  return match ? { letter: match[1], title: match[2] } : { letter: null, title: name }
}

/**
 * A necessary lower bound on unserved critical energy, from physics alone: in an outage hour
 * no schedule can serve more critical load than the available solar plus the battery's power
 * limit. Hours where even that falls short contribute their gap. (The real minimum can be
 * higher, because the battery can also run out of stored energy.)
 */
export function criticalPowerLowerBound(run: OptimizationRunResponse): { kwh: number; hours: number[] } {
  const { scenario } = run
  const s = run.optimized_schedule
  const maxDischarge = scenario.battery.max_discharge_kw
  let kwh = 0
  const hours: number[] = []
  scenario.grid.availability.forEach((available, hour) => {
    if (available) return
    const criticalDemand = s.critical_served_kw[hour] + s.critical_unserved_kw[hour]
    const solar = scenario.solar_generation_kw[hour] * scenario.solar_multiplier[hour]
    const gap = criticalDemand - solar - maxDischarge
    if (gap > 1e-6) {
      kwh += gap
      hours.push(hour)
    }
  })
  return { kwh, hours }
}

export type Direction = 'lower' | 'higher' | 'neutral'

export interface Change {
  baseline: number | null
  optimized: number | null
  /** optimized - baseline, in the metric's unit. */
  delta: number | null
  /** "neutral" metrics are shown without a better/worse judgement. */
  verdict: Verdict | 'neutral'
}

/** Compare one value where the backend gives no verdict, with an explicit direction. */
export function compareValues(
  baseline: number | null | undefined,
  optimized: number | null | undefined,
  direction: Direction,
  tolerance = 1e-6,
): Change {
  if (baseline == null || optimized == null) {
    return { baseline: baseline ?? null, optimized: optimized ?? null, delta: null, verdict: 'neutral' }
  }
  const delta = optimized - baseline
  if (direction === 'neutral') return { baseline, optimized, delta, verdict: 'neutral' }
  if (Math.abs(delta) <= tolerance) return { baseline, optimized, delta, verdict: 'unchanged' }
  const better = direction === 'lower' ? delta < 0 : delta > 0
  return { baseline, optimized, delta, verdict: better ? 'improved' : 'worsened' }
}

/**
 * Factual sentences about what changed between the schedules. They state differences in the
 * numbers; they do not claim causes the backend does not report.
 */
export function tradeOffNotes(run: OptimizationRunResponse): string[] {
  const b = run.resilience.baseline
  const o = run.resilience.optimized
  const notes: string[] = []
  const tol = 0.05 // kWh; below display precision

  const critical = b.unserved_critical_energy_kwh - o.unserved_critical_energy_kwh
  const flexible = o.unserved_flexible_energy_kwh - b.unserved_flexible_energy_kwh
  const total = b.total_unserved_energy_kwh - o.total_unserved_energy_kwh

  if (critical > tol) {
    notes.push(`GridWise loses ${formatEnergy(critical)} less essential power than running without it.`)
  } else if (critical < -tol) {
    notes.push(`GridWise loses ${formatEnergy(-critical)} more essential power than running without it.`)
  }
  if (flexible > tol) {
    notes.push(`To do that, it pauses ${formatEnergy(flexible)} more of the less urgent use.`)
  } else if (flexible < -tol) {
    notes.push(`It also pauses ${formatEnergy(-flexible)} less of the less urgent use.`)
  }
  if (Math.abs(total) <= tol && (Math.abs(critical) > tol || Math.abs(flexible) > tol)) {
    notes.push('The total power delivered is the same either way: the difference is who gets it.')
  } else if (Math.abs(total) > tol) {
    notes.push(
      `In total GridWise delivers ${formatEnergy(Math.abs(total))} ${total > 0 ? 'more' : 'less'} energy than running without it.`,
    )
  }

  const socDelta = o.battery_final_soc_kwh - b.battery_final_soc_kwh
  if (Math.abs(socDelta) > tol) {
    notes.push(
      `With GridWise the battery ends the day with ${formatEnergy(Math.abs(socDelta))} ${socDelta > 0 ? 'more' : 'less'} energy left.`,
    )
  }
  const cost = run.improvement.total_operating_cost_inr
  if (cost.verdict === 'worsened') {
    notes.push(`With GridWise the running cost is ${formatInr(cost.absolute_change)} higher.`)
  } else if (cost.verdict === 'improved') {
    notes.push(`With GridWise the running cost is ${formatInr(-cost.absolute_change)} lower.`)
  }
  if (notes.length === 0) notes.push('Both ways, every building gets its power; they differ only in cost and battery use.')
  return notes
}
