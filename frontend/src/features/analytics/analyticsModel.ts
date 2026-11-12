/**
 * Analytics calculations. Pure functions over backend responses only.
 *
 * Every number is a backend field or an exact identity over backend arrays:
 *   hourly energy charge  = grid_import_kw[h] x tariff_inr_per_kwh[h] x dt
 *   hourly emissions      = grid_import_kw[h] x grid_carbon_kg_per_kwh[h] x dt
 *   energy served         = sum_h (critical_served_kw + flexible_served_kw) x dt + ev_energy_delivered_kwh
 *   billed cost per kWh   = total_billed_cost_inr / energy served
 * The sums are checked against the backend's own totals (energy_cost_inr, carbon_emissions_kg),
 * so a mismatch would be shown, not hidden. Nothing is historical: these are simulated days.
 */
import type { MetricComparison, OptimizationRunResponse, PresetId, PresetSummary, Verdict } from '../../api/types'
import { isNegligibleChange } from '../../design/delta'
import { compareValues, splitPresetName, type ScheduleView } from '../../domain/resilience'
import type { CsvCell } from '../shared/download'
import { formatEnergy, formatInr, formatNumber, formatPercent, formatPower } from '../../domain/format'

/**
 * Length of one schedule step in hours. The backend's schedules are 24 hourly averages
 * (backend/app/models/scenario.py: HORIZON_HOURS = 24, TIME_STEP_HOURS = 1.0); the step is not
 * part of the API response, and the tests check the identities above against backend totals.
 */
export const TIME_STEP_HOURS = 1

export const SCOPE_LABEL = 'Scenario analytics: five simulated 24-hour presets solved by the optimizer. Not historical or measured data.'

export const SCHEDULES: ScheduleView[] = ['baseline', 'optimized']

/** Absolute tolerance for "the hourly sum equals the backend total" (display precision is ₹1 / 1 kg). */
const MATCH_TOLERANCE = 0.01

const scheduleOf = (run: OptimizationRunResponse, view: ScheduleView) =>
  view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
const metricsOf = (run: OptimizationRunResponse, view: ScheduleView) =>
  view === 'optimized' ? run.optimized_metrics : run.baseline_metrics

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

// ---------------------------------------------------------------------------------------
// Hourly cost and carbon
// ---------------------------------------------------------------------------------------

export interface HourlyMoneyRow {
  hour: number
  gridAvailable: boolean
  tariffInrPerKwh: number
  carbonKgPerKwh: number
  baselineGridKw: number
  optimizedGridKw: number
  /** grid import x tariff x dt */
  baselineCostInr: number
  optimizedCostInr: number
  /** grid import x carbon intensity x dt */
  baselineCarbonKg: number
  optimizedCarbonKg: number
}

export function hourlyCostAndCarbon(run: OptimizationRunResponse): HourlyMoneyRow[] {
  const tariff = run.scenario.tariff_inr_per_kwh
  const carbon = run.scenario.grid_carbon_kg_per_kwh
  const b = run.baseline_schedule.grid_import_kw
  const o = run.optimized_schedule.grid_import_kw
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    gridAvailable: run.scenario.grid.availability[hour] ?? true,
    tariffInrPerKwh: tariff[hour],
    carbonKgPerKwh: carbon[hour],
    baselineGridKw: b[hour],
    optimizedGridKw: o[hour],
    baselineCostInr: b[hour] * tariff[hour] * TIME_STEP_HOURS,
    optimizedCostInr: o[hour] * tariff[hour] * TIME_STEP_HOURS,
    baselineCarbonKg: b[hour] * carbon[hour] * TIME_STEP_HOURS,
    optimizedCarbonKg: o[hour] * carbon[hour] * TIME_STEP_HOURS,
  }))
}

export interface TotalCheck {
  hourlySum: number
  backendTotal: number
  matches: boolean
}

/** The hourly energy charges summed, against the backend's energy_cost_inr. */
export function energyCostCheck(run: OptimizationRunResponse, view: ScheduleView): TotalCheck {
  const rows = hourlyCostAndCarbon(run)
  const hourlySum = sum(rows.map((row) => (view === 'optimized' ? row.optimizedCostInr : row.baselineCostInr)))
  const backendTotal = metricsOf(run, view).energy_cost_inr
  return { hourlySum, backendTotal, matches: Math.abs(hourlySum - backendTotal) <= MATCH_TOLERANCE }
}

/** The hourly emissions summed, against the backend's carbon_emissions_kg. */
export function carbonCheck(run: OptimizationRunResponse, view: ScheduleView): TotalCheck {
  const rows = hourlyCostAndCarbon(run)
  const hourlySum = sum(rows.map((row) => (view === 'optimized' ? row.optimizedCarbonKg : row.baselineCarbonKg)))
  const backendTotal = metricsOf(run, view).carbon_emissions_kg
  return { hourlySum, backendTotal, matches: Math.abs(hourlySum - backendTotal) <= MATCH_TOLERANCE }
}

/** The hour with the highest grid import (the first, if several tie) and that import. */
export function peakHour(run: OptimizationRunResponse, view: ScheduleView): { hour: number; kw: number } {
  const grid = scheduleOf(run, view).grid_import_kw
  let hour = 0
  for (let h = 1; h < grid.length; h++) if (grid[h] > grid[hour]) hour = h
  return { hour, kw: grid[hour] }
}

/** demand charge = rate x peak grid import, against the backend's demand_charge_inr. */
export function demandChargeCheck(run: OptimizationRunResponse, view: ScheduleView) {
  const peak = peakHour(run, view)
  const rate = run.scenario.billing.demand_charge_inr_per_kw
  const computed = rate * peak.kw
  const backendTotal = metricsOf(run, view).demand_charge_inr
  return { rate, peakHour: peak.hour, peakKw: peak.kw, computed, backendTotal, matches: Math.abs(computed - backendTotal) <= MATCH_TOLERANCE }
}

// ---------------------------------------------------------------------------------------
// Cost stack and energy served
// ---------------------------------------------------------------------------------------

export interface CostStack {
  energyCharge: number
  demandCharge: number
  bill: number
  wear: number
  operating: number
  /** energy + demand = bill, and bill + wear = operating, at backend precision. */
  billAddsUp: boolean
  operatingAddsUp: boolean
}

export function costStack(run: OptimizationRunResponse, view: ScheduleView): CostStack {
  const m = metricsOf(run, view)
  return {
    energyCharge: m.energy_cost_inr,
    demandCharge: m.demand_charge_inr,
    bill: m.total_billed_cost_inr,
    wear: m.battery_wear_cost_inr,
    operating: m.total_operating_cost_inr,
    billAddsUp: Math.abs(m.energy_cost_inr + m.demand_charge_inr - m.total_billed_cost_inr) <= MATCH_TOLERANCE,
    operatingAddsUp: Math.abs(m.total_billed_cost_inr + m.battery_wear_cost_inr - m.total_operating_cost_inr) <= MATCH_TOLERANCE,
  }
}

export interface EnergyServed {
  /** sum of critical + flexible building load served, kWh */
  buildingKwh: number
  /** ev_energy_delivered_kwh */
  evKwh: number
  /** building + EV: the served part of the backend's total load (critical + flexible + EV) */
  totalKwh: number
  /** resilience.scenario.total_load_kwh */
  totalLoadKwh: number
  /** totalKwh / totalLoadKwh x 100, which equals the backend's total_load_served_percentage */
  servedPercent: number | null
}

export function energyServed(run: OptimizationRunResponse, view: ScheduleView): EnergyServed {
  const s = scheduleOf(run, view)
  const buildingKwh = sum(s.critical_served_kw.map((critical, hour) => (critical + s.flexible_served_kw[hour]) * TIME_STEP_HOURS))
  const evKwh = metricsOf(run, view).ev_energy_delivered_kwh
  const totalKwh = buildingKwh + evKwh
  const totalLoadKwh = run.resilience.scenario.total_load_kwh
  return { buildingKwh, evKwh, totalKwh, totalLoadKwh, servedPercent: totalLoadKwh > 0 ? (100 * totalKwh) / totalLoadKwh : null }
}

/**
 * Billed cost per kWh served = total_billed_cost_inr / energy served. A normalized indicator,
 * not a tariff. null when nothing was served or a value is missing (never Infinity or 0).
 */
export function billPerKwhServed(run: OptimizationRunResponse, view: ScheduleView): number | null {
  const bill = metricsOf(run, view).total_billed_cost_inr
  const served = energyServed(run, view).totalKwh
  return finite(bill) && finite(served) && served > 1e-9 ? bill / served : null
}

export const BILL_PER_KWH_FORMULA = 'Billed cost per kWh served = total billed cost ÷ energy served (buildings + EV)'

// ---------------------------------------------------------------------------------------
// Executive energy totals, resilience comparison
// ---------------------------------------------------------------------------------------

export interface PairRow {
  label: string
  source: string
  baseline: number | null
  optimized: number | null
  unit: 'kWh' | 'kW' | '%' | 'h' | 'INR' | 'kg' | 'ratio'
}

export function energyTotals(run: OptimizationRunResponse): PairRow[] {
  const b = run.baseline_metrics
  const o = run.optimized_metrics
  const served = { baseline: energyServed(run, 'baseline'), optimized: energyServed(run, 'optimized') }
  return [
    { label: 'Grid energy imported', source: 'total_grid_import_kwh', baseline: b.total_grid_import_kwh, optimized: o.total_grid_import_kwh, unit: 'kWh' },
    { label: 'Solar energy used', source: 'solar_utilized_kwh', baseline: b.solar_utilized_kwh, optimized: o.solar_utilized_kwh, unit: 'kWh' },
    { label: 'Battery energy discharged', source: 'battery_discharged_kwh', baseline: b.battery_discharged_kwh, optimized: o.battery_discharged_kwh, unit: 'kWh' },
    { label: 'Battery energy charged', source: 'battery_charged_kwh', baseline: b.battery_charged_kwh, optimized: o.battery_charged_kwh, unit: 'kWh' },
    { label: 'Building energy served', source: 'sum of critical_served_kw + flexible_served_kw', baseline: served.baseline.buildingKwh, optimized: served.optimized.buildingKwh, unit: 'kWh' },
    { label: 'EV energy delivered', source: 'ev_energy_delivered_kwh', baseline: b.ev_energy_delivered_kwh, optimized: o.ev_energy_delivered_kwh, unit: 'kWh' },
  ]
}

export function solarAndBattery(run: OptimizationRunResponse): PairRow[] {
  const b = run.baseline_metrics
  const o = run.optimized_metrics
  return [
    { label: 'Solar available', source: 'total_solar_generation_kwh', baseline: b.total_solar_generation_kwh, optimized: o.total_solar_generation_kwh, unit: 'kWh' },
    { label: 'Solar used', source: 'solar_utilized_kwh', baseline: b.solar_utilized_kwh, optimized: o.solar_utilized_kwh, unit: 'kWh' },
    { label: 'Solar curtailed', source: 'solar_curtailed_kwh', baseline: b.solar_curtailed_kwh, optimized: o.solar_curtailed_kwh, unit: 'kWh' },
    { label: 'Battery charged', source: 'battery_charged_kwh', baseline: b.battery_charged_kwh, optimized: o.battery_charged_kwh, unit: 'kWh' },
    { label: 'Battery discharged', source: 'battery_discharged_kwh', baseline: b.battery_discharged_kwh, optimized: o.battery_discharged_kwh, unit: 'kWh' },
    { label: 'Equivalent full cycles', source: 'battery_equivalent_full_cycles', baseline: b.battery_equivalent_full_cycles, optimized: o.battery_equivalent_full_cycles, unit: 'ratio' },
    { label: 'Stored at end of day', source: 'battery_final_soc_kwh', baseline: b.battery_final_soc_kwh, optimized: o.battery_final_soc_kwh, unit: 'kWh' },
  ]
}

export interface ResilienceRow extends PairRow {
  direction: 'higher' | 'lower' | 'neutral'
}

export function resilienceRows(run: OptimizationRunResponse): ResilienceRow[] {
  const b = run.resilience.baseline
  const o = run.resilience.optimized
  const pct = (v: number | null) => (v === null ? null : v * 100)
  return [
    { label: 'Critical load served', source: 'critical_load_served_percentage', baseline: b.critical_load_served_percentage, optimized: o.critical_load_served_percentage, unit: '%', direction: 'higher' },
    { label: 'Flexible load served', source: 'flexible_load_served_percentage', baseline: b.flexible_load_served_percentage, optimized: o.flexible_load_served_percentage, unit: '%', direction: 'higher' },
    { label: 'Total load served', source: 'total_load_served_percentage', baseline: b.total_load_served_percentage, optimized: o.total_load_served_percentage, unit: '%', direction: 'higher' },
    { label: 'Critical load reliability', source: 'critical_load_reliability', baseline: pct(b.critical_load_reliability), optimized: pct(o.critical_load_reliability), unit: '%', direction: 'higher' },
    { label: 'Critical loss-of-load hours', source: 'critical_loss_of_load_hours', baseline: b.critical_loss_of_load_hours, optimized: o.critical_loss_of_load_hours, unit: 'h', direction: 'lower' },
    { label: 'Critical energy unserved', source: 'unserved_critical_energy_kwh', baseline: b.unserved_critical_energy_kwh, optimized: o.unserved_critical_energy_kwh, unit: 'kWh', direction: 'lower' },
    { label: 'Flexible energy unserved', source: 'unserved_flexible_energy_kwh', baseline: b.unserved_flexible_energy_kwh, optimized: o.unserved_flexible_energy_kwh, unit: 'kWh', direction: 'lower' },
    { label: 'EV energy unserved', source: 'ev_unserved_energy_kwh', baseline: b.ev_unserved_energy_kwh, optimized: o.ev_unserved_energy_kwh, unit: 'kWh', direction: 'lower' },
    { label: 'Battery energy delivered in outages', source: 'battery_energy_delivered_during_outages_kwh', baseline: b.battery_energy_delivered_during_outages_kwh, optimized: o.battery_energy_delivered_during_outages_kwh, unit: 'kWh', direction: 'neutral' },
    { label: 'Solar energy used in outages', source: 'solar_energy_used_during_outages_kwh', baseline: b.solar_energy_used_during_outages_kwh, optimized: o.solar_energy_used_during_outages_kwh, unit: 'kWh', direction: 'neutral' },
    { label: 'Stored at end of day', source: 'battery_final_soc_kwh', baseline: b.battery_final_soc_kwh, optimized: o.battery_final_soc_kwh, unit: 'kWh', direction: 'neutral' },
    { label: 'Shortfall against end-of-day requirement', source: 'terminal_soc_shortfall_kwh', baseline: b.terminal_soc_shortfall_kwh, optimized: o.terminal_soc_shortfall_kwh, unit: 'kWh', direction: 'lower' },
  ]
}

// ---------------------------------------------------------------------------------------
// Five-preset matrix (fixed A-E order, never ranked)
// ---------------------------------------------------------------------------------------

export type ShownVerdict = Verdict | 'neutral' | 'unavailable'

/** A backend comparison with solver noise read as "unchanged" (same rule as DeltaBadge). */
export function shownVerdict(
  comparison: Pick<MetricComparison, 'baseline' | 'absolute_change' | 'verdict'> | null | undefined,
  display: 'percent' | 'absolute' = 'percent',
  formatAbsolute?: (value: number) => string,
): ShownVerdict {
  if (!comparison) return 'unavailable'
  return isNegligibleChange(comparison, display, formatAbsolute) ? 'unchanged' : comparison.verdict
}

export interface MatrixCells {
  bill: number
  servedKwh: number
  billPerKwh: number | null
  peakKw: number
  carbonKg: number
  criticalServedPct: number | null
  unservedCriticalKwh: number
  unservedFlexibleKwh: number
  unservedEvKwh: number
  terminalShortfallKwh: number
}

export interface MatrixRow {
  presetId: PresetId
  letter: string | null
  title: string
  run: OptimizationRunResponse
  cells: Record<ScheduleView, MatrixCells>
  /** Optimized against baseline, with noise shown as unchanged. */
  verdicts: {
    bill: ShownVerdict
    peak: ShownVerdict
    carbon: ShownVerdict
    criticalServed: ShownVerdict
    unservedCritical: ShownVerdict
    unservedFlexible: ShownVerdict
  }
  baselineShortfall: boolean
  optimizedShortfall: boolean
  baselineInfeasible: boolean
}

function cellsFor(run: OptimizationRunResponse, view: ScheduleView): MatrixCells {
  const m = metricsOf(run, view)
  const r = run.resilience[view]
  return {
    bill: m.total_billed_cost_inr,
    servedKwh: energyServed(run, view).totalKwh,
    billPerKwh: billPerKwhServed(run, view),
    peakKw: m.peak_grid_demand_kw,
    carbonKg: m.carbon_emissions_kg,
    criticalServedPct: r.critical_load_served_percentage,
    unservedCriticalKwh: r.unserved_critical_energy_kwh,
    unservedFlexibleKwh: r.unserved_flexible_energy_kwh,
    unservedEvKwh: r.ev_unserved_energy_kwh,
    terminalShortfallKwh: r.terminal_soc_shortfall_kwh,
  }
}

const SHORTFALL_TOLERANCE_KWH = 0.05

/**
 * One row per preset that has a result, in the order the presets are given (the backend's A-E
 * order). Presets still loading or failed are left out by the caller and shown as such.
 */
export function matrixRow(preset: PresetSummary, run: OptimizationRunResponse): MatrixRow {
  const i = run.improvement
  const crit = compareValues(run.resilience.baseline.critical_load_served_percentage, run.resilience.optimized.critical_load_served_percentage, 'higher')
  const { letter, title } = splitPresetName(preset.name)
  const pp = (v: number) => `${v.toFixed(1)} pp`
  const kwh = (v: number) => `${v.toFixed(1)} kWh`
  return {
    presetId: preset.id,
    letter,
    title,
    run,
    cells: { baseline: cellsFor(run, 'baseline'), optimized: cellsFor(run, 'optimized') },
    verdicts: {
      bill: shownVerdict(i.total_billed_cost_inr),
      peak: shownVerdict(i.peak_grid_demand_kw),
      carbon: shownVerdict(i.carbon_emissions_kg),
      criticalServed:
        crit.delta === null || crit.verdict === 'neutral'
          ? 'unavailable'
          : shownVerdict({ baseline: crit.baseline ?? 0, absolute_change: crit.delta, verdict: crit.verdict }, 'absolute', pp),
      unservedCritical: shownVerdict(i.unserved_critical_energy_kwh, 'absolute', kwh),
      unservedFlexible: shownVerdict(i.unserved_flexible_energy_kwh, 'absolute', kwh),
    },
    baselineShortfall: run.resilience.baseline.terminal_soc_shortfall_kwh > SHORTFALL_TOLERANCE_KWH,
    optimizedShortfall: run.resilience.optimized.terminal_soc_shortfall_kwh > SHORTFALL_TOLERANCE_KWH,
    baselineInfeasible: !run.baseline_feasible,
  }
}

// ---------------------------------------------------------------------------------------
// CSV exports (raw backend precision; missing values stay empty)
// ---------------------------------------------------------------------------------------

const DATA_SOURCE = 'simulated'

const HOURLY_HEADER = [
  'preset_id', 'scenario_name', 'schedule', 'hour', 'time_step_hours', 'grid_available',
  'tariff_inr_per_kwh', 'grid_carbon_kg_per_kwh', 'grid_import_kw', 'solar_used_kw', 'solar_curtailed_kw',
  'battery_charge_kw', 'battery_discharge_kw', 'battery_soc_kwh_end_of_hour', 'ev_charge_kw',
  'critical_served_kw', 'flexible_served_kw', 'critical_unserved_kw', 'flexible_unserved_kw',
  'data_source', 'exported_at_browser_time',
]

/** 24 rows per schedule (baseline, then optimized) with the scenario's tariff and carbon intensity. */
export function hourlyScheduleCsv(presetId: PresetId, run: OptimizationRunResponse, exportedAt: string): CsvCell[][] {
  const rows: CsvCell[][] = [HOURLY_HEADER]
  for (const view of SCHEDULES) {
    const s = scheduleOf(run, view)
    for (let hour = 0; hour < 24; hour++) {
      rows.push([
        presetId, run.scenario_name, view, hour, TIME_STEP_HOURS, run.scenario.grid.availability[hour],
        run.scenario.tariff_inr_per_kwh[hour], run.scenario.grid_carbon_kg_per_kwh[hour],
        s.grid_import_kw[hour], s.solar_used_kw[hour], s.solar_curtailed_kw[hour],
        s.battery_charge_kw[hour], s.battery_discharge_kw[hour], s.battery_soc_kwh[hour], s.ev_charge_kw[hour],
        s.critical_served_kw[hour], s.flexible_served_kw[hour], s.critical_unserved_kw[hour], s.flexible_unserved_kw[hour],
        DATA_SOURCE, exportedAt,
      ])
    }
  }
  return rows
}

/** Units of each backend improvement metric, for the CSV. */
export const IMPROVEMENT_UNITS: Record<string, string> = {
  grid_import_kwh: 'kWh',
  solar_utilized_kwh: 'kWh',
  renewable_self_consumption_ratio: 'ratio 0-1',
  solar_share_of_consumption: 'ratio 0-1',
  energy_cost_inr: 'INR',
  demand_charge_inr: 'INR',
  total_billed_cost_inr: 'INR',
  total_electricity_cost_inr: 'INR',
  battery_wear_cost_inr: 'INR',
  total_operating_cost_inr: 'INR',
  carbon_emissions_kg: 'kg CO2e',
  peak_grid_demand_kw: 'kW',
  objective_value_inr: 'INR (optimizer objective, not billed)',
  unserved_critical_energy_kwh: 'kWh',
  unserved_flexible_energy_kwh: 'kWh',
  ev_unserved_energy_kwh: 'kWh',
  unserved_energy_penalty_inr: 'INR (assumed value, not billed)',
}

const METRIC_HEADER = ['preset_id', 'scenario_name', 'metric', 'unit', 'baseline', 'optimized', 'absolute_change', 'improvement_percent', 'verdict', 'data_source', 'exported_at_browser_time']

/** Every comparison the backend returned in `improvement`, in its order. A null comparison stays empty. */
export function metricComparisonCsv(presetId: PresetId, run: OptimizationRunResponse, exportedAt: string): CsvCell[][] {
  const rows: CsvCell[][] = [METRIC_HEADER]
  for (const [metric, value] of Object.entries(run.improvement) as Array<[string, MetricComparison | null]>) {
    rows.push(
      value
        ? [presetId, run.scenario_name, metric, IMPROVEMENT_UNITS[metric] ?? '', value.baseline, value.optimized, value.absolute_change, value.improvement_percent, value.verdict, DATA_SOURCE, exportedAt]
        : [presetId, run.scenario_name, metric, IMPROVEMENT_UNITS[metric] ?? '', null, null, null, null, 'unavailable', DATA_SOURCE, exportedAt],
    )
  }
  return rows
}

const MATRIX_HEADER = [
  'preset_id', 'scenario_name', 'schedule', 'total_billed_cost_inr', 'energy_served_kwh_derived', 'billed_cost_per_kwh_served_inr_derived',
  'peak_grid_demand_kw', 'carbon_emissions_kg', 'critical_load_served_percentage', 'unserved_critical_energy_kwh',
  'unserved_flexible_energy_kwh', 'ev_unserved_energy_kwh', 'terminal_soc_shortfall_kwh', 'baseline_feasible',
  'data_source', 'exported_at_browser_time',
]

/** Two rows per preset (baseline, optimized), in the order given. */
export function scenarioMatrixCsv(rows: MatrixRow[], exportedAt: string): CsvCell[][] {
  const out: CsvCell[][] = [MATRIX_HEADER]
  for (const row of rows) {
    for (const view of SCHEDULES) {
      const c = row.cells[view]
      out.push([
        row.presetId, row.run.scenario_name, view, c.bill, c.servedKwh, c.billPerKwh,
        c.peakKw, c.carbonKg, c.criticalServedPct, c.unservedCriticalKwh,
        c.unservedFlexibleKwh, c.unservedEvKwh, c.terminalShortfallKwh, row.run.baseline_feasible,
        DATA_SOURCE, exportedAt,
      ])
    }
  }
  return out
}

/** The selected preset's response exactly as received, as pretty-printed JSON. */
export function rawJson(run: OptimizationRunResponse): string {
  return JSON.stringify(run, null, 2)
}

/** A value in its unit, at display precision; an em dash when missing. */
export function formatUnit(value: number | null, unit: PairRow['unit']): string {
  if (value === null) return '—'
  switch (unit) {
    case 'kWh':
      return formatEnergy(value, 1)
    case 'kW':
      return formatPower(value, 1)
    case '%':
      return formatPercent(value, 1)
    case 'h':
      return `${formatNumber(value, 0)} h`
    case 'INR':
      return formatInr(value)
    case 'kg':
      return `${formatNumber(value, 0)} kg`
    case 'ratio':
      return formatNumber(value, 2)
  }
}
