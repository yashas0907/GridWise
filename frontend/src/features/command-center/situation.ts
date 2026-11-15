/**
 * The Command Center's opening sentences: what the plan changes and what the outage costs, in
 * words, from the backend's own comparisons and resilience metrics. Nothing is estimated here.
 */
import type { MetricComparison, OptimizationRunResponse } from '../../api/types'
import { formatHourSpans, formatInr, formatNumber } from '../../domain/format'

function change(c: MetricComparison, noun: string, format: (v: number) => string): string | null {
  const pct = c.improvement_percent
  if (c.verdict === 'unchanged' || pct === null || Math.abs(pct) < 0.05) return `leaves ${noun} unchanged`
  const verb = c.verdict === 'improved' ? (c.absolute_change < 0 ? 'cuts' : 'raises') : c.absolute_change > 0 ? 'raises' : 'lowers'
  return `${verb} ${noun} by ${formatNumber(Math.abs(pct), 1)}% (${format(Math.abs(c.absolute_change))})`
}

export interface Situation {
  /** One line on the scenario itself: outage hours and solar. */
  scenario: string
  /** What the optimized plan changes against the rule-based baseline. */
  plan: string
  /** Why the bill rises, when the optimized plan costs more than the baseline. */
  billReason: string | null
  /** The trade-off or the warning, when there is one. */
  caveat: string | null
}

/**
 * Said whenever the optimized bill is higher, never hidden: the usual reason is that the
 * baseline ends the day with less stored energy than it started with, which its bill never pays
 * for; otherwise the optimizer is trading the bill for carbon and battery wear.
 */
function billReason(run: OptimizationRunResponse): string | null {
  if (run.improvement.total_billed_cost_inr.verdict !== 'worsened') return null
  const shortfall = run.resilience.baseline.terminal_soc_shortfall_kwh
  if (shortfall > 0.05) {
    return `Why the bill is higher: the optimized plan refills the battery to its required end-of-day charge, while the baseline ends ${formatNumber(shortfall, 1)} kWh short, using stored energy it never pays to replace.`
  }
  return 'Why the bill is higher: the optimizer minimizes the bill together with the carbon penalty and battery wear, so it accepts a slightly higher bill where that lowers the combined cost.'
}

export function situation(run: OptimizationRunResponse): Situation {
  const i = run.improvement
  const outage = run.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h]))
  const solarCut = run.scenario.solar_multiplier.some((m) => m < 1)
  const scenario =
    (outage.length > 0 ? `The grid is down ${formatHourSpans(outage)}` : 'The grid is available all day') +
    (solarCut ? ' and solar runs below forecast in some hours.' : '.')

  const parts = [
    change(i.peak_grid_demand_kw, 'peak grid demand', (v) => `${formatNumber(v, 1)} kW`),
    change(i.total_billed_cost_inr, 'the bill', (v) => formatInr(v)),
  ].filter(Boolean)
  const plan = `Against the rule-based baseline, the optimized plan ${parts.join(' and ')}.`

  const r = run.resilience.optimized
  let caveat: string | null = null
  if (r.resilience_status === 'critical_load_at_risk') {
    caveat = `Even so, ${formatNumber(r.unserved_critical_energy_kwh, 1)} kWh of critical demand cannot be served during the outage.`
  } else if (r.resilience_status === 'critical_load_protected') {
    caveat = `Critical load is fully served; ${formatNumber(r.unserved_flexible_energy_kwh, 1)} kWh of flexible load is shed to protect it.`
  } else if (i.carbon_emissions_kg.verdict === 'worsened') {
    caveat = `Carbon rises slightly (${formatNumber(Math.abs(i.carbon_emissions_kg.absolute_change), 1)} kg CO₂e): every battery cycle loses some energy that the grid replaces.`
  }
  return { scenario, plan, billReason: billReason(run), caveat }
}
