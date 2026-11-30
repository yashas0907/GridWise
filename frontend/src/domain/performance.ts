/**
 * Pure helpers for the Command Center. Every value is a field of the backend's optimization
 * response, or a direct difference of two such fields; nothing is estimated.
 */
import type { Assumption, MetricComparison, OptimizationRunResponse } from '../api/types'
import { formatEnergy, formatInr, formatNumber, formatPercent } from './format'
import type { ScheduleView } from './resilience'
import { FLOW_EPSILON_KW, twinHour } from './twin'

export type KpiKey = 'bill' | 'peak' | 'carbon' | 'solarShare' | 'cycles'

export interface PerformanceKpi {
  key: KpiKey
  label: string
  /** The exact `*_metrics` field, for traceability. */
  field: string
  /** Optimized value at display precision; null when the response does not contain it. */
  value: string | null
  unit?: string
  baseline: string | null
  /** Backend comparison to show as a badge, or null when no verdict applies. */
  comparison: Pick<MetricComparison, 'baseline' | 'absolute_change' | 'verdict'> | null
  /** How the badge expresses the change: relative percent, or in the value's own unit. */
  display: 'percent' | 'absolute'
  formatAbsolute?: (value: number) => string
  /** Shown instead of a badge when a change exists but no good/bad verdict applies. */
  neutralChange?: string
  assumption?: { title: string; description: string }
  note?: { text: string; tone: 'caution' | 'neutral' }
}

function finite(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function findAssumption(run: OptimizationRunResponse, name: string): Assumption | undefined {
  return run.assumptions.find((assumption) => assumption.name === name)
}

const pp = (value: number) => `${formatNumber(value, 1)} pts`

/**
 * How far below its end-of-day battery requirement each schedule finishes (kWh), from
 * `resilience.<schedule>.terminal_soc_shortfall_kwh`.
 */
export function terminalShortfalls(run: OptimizationRunResponse): { baseline: number; optimized: number } {
  return {
    baseline: run.resilience.baseline.terminal_soc_shortfall_kwh,
    optimized: run.resilience.optimized.terminal_soc_shortfall_kwh,
  }
}

/**
 * The sentence that keeps the bill honest. A schedule that ends the day with less stored
 * energy than it must hold has used energy it never paid for, so a lower bill is not
 * automatically a better result.
 */
export function billNote(run: OptimizationRunResponse): PerformanceKpi['note'] | undefined {
  const { baseline, optimized } = terminalShortfalls(run)
  const b = run.baseline_metrics.total_billed_cost_inr
  const o = run.optimized_metrics.total_billed_cost_inr
  if (baseline > 0.05) {
    return {
      tone: 'caution',
      text:
        b < o
          ? `Without GridWise, the battery ends the day ${formatEnergy(baseline)} emptier than it must, so part of that lower bill is battery energy borrowed and not replaced.`
          : `Without GridWise, the battery also ends the day ${formatEnergy(baseline)} emptier than it must.`,
    }
  }
  if (optimized > 0.05) {
    return { tone: 'caution', text: `With GridWise, the battery ends the day ${formatEnergy(optimized)} emptier than it must.` }
  }
  return undefined
}

/** The five headline KPIs, optimized first with the baseline for comparison. */
export function performanceKpis(run: OptimizationRunResponse): PerformanceKpi[] {
  const b = run.baseline_metrics
  const o = run.optimized_metrics
  const i = run.improvement
  const demandCharge = findAssumption(run, 'demand_charge_inr_per_kw')
  const scenarioData = findAssumption(run, 'scenario_data')
  const wear = findAssumption(run, 'battery_wear_cost_inr_per_kwh')
  const shareB = finite(b.solar_share_of_consumption) ? b.solar_share_of_consumption * 100 : null
  const shareO = finite(o.solar_share_of_consumption) ? o.solar_share_of_consumption * 100 : null
  const cyclesDelta =
    finite(b.battery_equivalent_full_cycles) && finite(o.battery_equivalent_full_cycles)
      ? o.battery_equivalent_full_cycles - b.battery_equivalent_full_cycles
      : null

  return [
    {
      key: 'bill',
      label: 'Electricity bill',
      field: 'total_billed_cost_inr',
      value: finite(o.total_billed_cost_inr) ? formatInr(o.total_billed_cost_inr) : null,
      baseline: finite(b.total_billed_cost_inr) ? formatInr(b.total_billed_cost_inr) : null,
      comparison: i.total_billed_cost_inr,
      display: 'percent',
      assumption: demandCharge && {
        title: `Includes a peak charge of ${formatInr(demandCharge.value, 0)} for every kW of the day’s peak grid use`,
        description: demandCharge.description,
      },
      note: billNote(run),
    },
    {
      key: 'peak',
      label: 'Peak grid use',
      field: 'peak_grid_demand_kw',
      value: finite(o.peak_grid_demand_kw) ? formatNumber(o.peak_grid_demand_kw, 1) : null,
      unit: 'kW',
      baseline: finite(b.peak_grid_demand_kw) ? `${formatNumber(b.peak_grid_demand_kw, 1)} kW` : null,
      comparison: i.peak_grid_demand_kw,
      display: 'percent',
    },
    {
      key: 'carbon',
      label: 'Carbon emissions',
      field: 'carbon_emissions_kg',
      value: finite(o.carbon_emissions_kg) ? formatNumber(o.carbon_emissions_kg, 0) : null,
      unit: 'kg CO₂e',
      baseline: finite(b.carbon_emissions_kg) ? `${formatNumber(b.carbon_emissions_kg, 0)} kg CO₂e` : null,
      comparison: i.carbon_emissions_kg,
      display: 'percent',
      assumption: scenarioData && {
        title: 'Uses how much carbon the grid emits in each hour of this scenario',
        description: scenarioData.description,
      },
    },
    {
      key: 'solarShare',
      label: 'Powered by solar',
      field: 'solar_share_of_consumption',
      value: shareO === null ? null : formatPercent(shareO),
      baseline: shareB === null ? null : formatPercent(shareB),
      // The backend compares the 0-1 ratios; the badge shows the change in percentage points.
      comparison:
        i.solar_share_of_consumption && shareB !== null && shareO !== null
          ? { baseline: shareB, absolute_change: shareO - shareB, verdict: i.solar_share_of_consumption.verdict }
          : null,
      display: 'absolute',
      formatAbsolute: pp,
    },
    {
      key: 'cycles',
      label: 'Battery use',
      field: 'battery_equivalent_full_cycles',
      value: finite(o.battery_equivalent_full_cycles) ? formatNumber(o.battery_equivalent_full_cycles, 2) : null,
      unit: 'full cycles',
      baseline: finite(b.battery_equivalent_full_cycles) ? `${formatNumber(b.battery_equivalent_full_cycles, 2)} cycles` : null,
      // More cycling is neither good nor bad in itself; its cost is battery wear.
      comparison: null,
      display: 'absolute',
      neutralChange:
        cyclesDelta === null
          ? undefined
          : Math.abs(cyclesDelta) < 0.005
            ? 'Same as without GridWise'
            : `${cyclesDelta > 0 ? '+' : '−'}${formatNumber(Math.abs(cyclesDelta), 2)} cycles (neither good nor bad)`,
      assumption: wear && {
        title: `Each kWh through the battery is costed at ${formatInr(wear.value, 0)} for wear and tear`,
        description: wear.description,
      },
    },
  ]
}

/** One hour of the aggregate campus energy balance, for the Command Center chart. */
export interface EnergyBalanceRow {
  hour: number
  gridKw: number | null
  solarKw: number | null
  dischargeKw: number | null
  /** Drawn below zero: energy put into the battery. */
  chargeKw: number | null
  /** Building demand (critical + flexible) plus EV charging. */
  demandKw: number | null
  /** Demand the schedule did not serve (critical + flexible). */
  unservedKw: number | null
  gridAvailable: boolean
}

/**
 * The campus balance hour by hour, built from `twinHour` so the chart and the Digital Twin use
 * the same transform. It is an aggregate: it says how much energy came from each source and
 * how much was used, not which source supplied which building.
 */
export function energyBalanceRows(run: OptimizationRunResponse, view: ScheduleView): EnergyBalanceRow[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const t = twinHour(run, view, hour)
    const unserved =
      t.critical.unservedKw === null || t.flexible.unservedKw === null ? null : t.critical.unservedKw + t.flexible.unservedKw
    return {
      hour,
      gridKw: t.grid.importKw,
      solarKw: t.solar.usedKw,
      dischargeKw: t.battery.dischargeKw,
      chargeKw: t.battery.chargeKw === null ? null : -t.battery.chargeKw,
      demandKw: t.totalDemandKw,
      unservedKw: unserved !== null && unserved > FLOW_EPSILON_KW ? unserved : 0,
      gridAvailable: t.gridAvailable,
    }
  })
}

/**
 * The backend's warnings, split so the operational ones lead. A "worse than the baseline on
 * '<metric>'" warning restates a comparison the KPIs already show, so it is grouped apart
 * rather than repeated at the top.
 */
const METRIC_WARNING = /^The optimized schedule is [\d.]+% worse than the baseline on '/

export function classifyWarnings(warnings: readonly string[]): { operational: string[]; tradeOffs: string[] } {
  return {
    operational: warnings.filter((warning) => !METRIC_WARNING.test(warning)),
    tradeOffs: warnings.filter((warning) => METRIC_WARNING.test(warning)),
  }
}
