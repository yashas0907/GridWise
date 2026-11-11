/**
 * Pure, testable helpers for the Resilience Center (no components here, so React fast refresh
 * keeps working in the component files).
 */
import type { Assumption, MetricComparison, OptimizationRunResponse, PriorityStage, Verdict } from '../../api/types'
import { ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatInr, formatNumber, formatPercent } from '../../domain/format'
import { compareValues, type Change } from '../../domain/resilience'

/** The four stacked series of the hourly load-service chart, served first, unserved on top. */
export const LOAD_SERIES = [
  { key: 'criticalServed', label: 'Critical served', color: ENERGY_COLORS.critical, opacity: 0.82 },
  { key: 'flexibleServed', label: 'Flexible served', color: ENERGY_COLORS.flexible, opacity: 0.5 },
  { key: 'criticalUnserved', label: 'Critical unserved', color: ENERGY_COLORS.unservedCritical, opacity: 1 },
  { key: 'flexibleUnserved', label: 'Flexible unserved', color: ENERGY_COLORS.unservedFlexible, opacity: 0.9 },
] as const

/** One sentence that states the measured outcome; "minimum possible" only when proven. */
export function outcomeSentence(run: OptimizationRunResponse): string {
  const o = run.resilience.optimized
  const provenMinimum =
    run.solver.proven_optimal && run.solver.priority_stages.some((stage) => stage.name === 'critical_load')
  switch (o.resilience_status) {
    case 'fully_served':
      return 'Every critical and flexible load and the EV requirement are served all day.'
    case 'critical_load_protected': {
      const parts = [
        o.unserved_flexible_energy_kwh > 0.05 ? `${formatEnergy(o.unserved_flexible_energy_kwh)} of flexible load` : null,
        o.ev_unserved_energy_kwh > 0.05 ? `${formatEnergy(o.ev_unserved_energy_kwh)} of EV charging` : null,
      ].filter(Boolean)
      return `All critical load is served. To protect it, ${parts.join(' and ')} ${parts.length > 1 ? 'are' : 'is'} not served.`
    }
    case 'critical_load_at_risk':
      return (
        `${formatEnergy(o.unserved_critical_energy_kwh)} of critical demand cannot be served` +
        (provenMinimum
          ? ', the smallest shortfall any schedule can achieve in this scenario (proven by the solver).'
          : '.')
      )
    default:
      return 'No physically valid schedule exists for this scenario.'
  }
}

export type RowVerdict = Verdict | 'neutral'

export interface ComparisonRow {
  label: string
  baseline: string
  optimized: string
  change: string
  verdict: RowVerdict
  note?: string
  assumption?: { title: string; description: string }
}

function signed(value: number | null, format: (v: number) => string): string {
  if (value === null) return '—'
  const text = format(Math.abs(value))
  if (/^₹?0(\.0+)?\b/.test(text)) return text
  return `${value > 0 ? '+' : '−'}${text}`
}

function fromBackend(label: string, c: MetricComparison, format: (v: number) => string): ComparisonRow {
  return {
    label,
    baseline: format(c.baseline),
    optimized: format(c.optimized),
    change: signed(c.absolute_change, format),
    verdict: c.verdict,
  }
}

function fromLocal(label: string, c: Change, format: (v: number) => string, note?: string): ComparisonRow {
  return {
    label,
    baseline: c.baseline === null ? '—' : format(c.baseline),
    optimized: c.optimized === null ? '—' : format(c.optimized),
    change: signed(c.delta, format),
    verdict: c.verdict,
    note,
  }
}

export function comparisonRows(run: OptimizationRunResponse): ComparisonRow[] {
  const b = run.resilience.baseline
  const o = run.resilience.optimized
  const i = run.improvement
  const pp = (v: number) => `${formatNumber(v, 1)} pp`
  const reliability = (v: number) => formatPercent(v * 100)
  const penalty = run.assumptions.find((a) => a.name === 'unserved_critical_penalty_inr_per_kwh')

  return [
    (() => {
      const change = compareValues(b.critical_load_served_percentage, o.critical_load_served_percentage, 'higher')
      // A change between two percentages is in percentage points, not percent.
      return { ...fromLocal('Critical load served', change, formatPercent), change: signed(change.delta, pp) }
    })(),
    {
      ...fromLocal(
        'Critical load reliability',
        compareValues(b.critical_load_reliability, o.critical_load_reliability, 'higher'),
        reliability,
      ),
      change: signed(
        o.critical_load_reliability !== null && b.critical_load_reliability !== null
          ? (o.critical_load_reliability - b.critical_load_reliability) * 100
          : null,
        pp,
      ),
      note: `Share of hours with critical load fully served (${b.critical_loss_of_load_hours} h lost in the baseline, ${o.critical_loss_of_load_hours} h optimized).`,
    },
    {
      ...fromLocal('Total load served', compareValues(b.total_load_served_percentage, o.total_load_served_percentage, 'higher'), formatPercent),
      change: signed(o.total_load_served_percentage - b.total_load_served_percentage, pp),
    },
    fromBackend('Critical energy unserved', i.unserved_critical_energy_kwh, formatEnergy),
    fromBackend('Flexible energy unserved', i.unserved_flexible_energy_kwh, formatEnergy),
    fromBackend('EV shortfall', i.ev_unserved_energy_kwh, formatEnergy),
    fromLocal(
      'Battery at end of day',
      compareValues(b.battery_final_soc_kwh, o.battery_final_soc_kwh, 'neutral'),
      formatEnergy,
      'More stored energy is not better in itself, so no verdict is given.',
    ),
    fromBackend('Total operating cost', i.total_operating_cost_inr, (v) => formatInr(v)),
    {
      ...fromBackend('Value of unserved energy', i.unserved_energy_penalty_inr, (v) => formatInr(v)),
      assumption: penalty
        ? {
            title: 'Unserved energy is valued with assumed penalties',
            description: `${formatInr(penalty.value)} per kWh of critical load, a lower rate for flexible load and EV energy. ${penalty.description}`,
          }
        : undefined,
    },
  ]
}

/** Plain-language kind of each backend assumption. */
export const ASSUMPTION_KIND_LABEL: Record<Assumption['kind'], string> = {
  billing_assumption: 'Billing assumption',
  cost_assumption: 'Cost assumption',
  objective_only: 'Steers the optimizer only',
  scenario_data: 'Scenario data',
  resilience_assumption: 'Resilience assumption',
}

/** An assumption's value at display precision, or null when it has none. */
export function assumptionValueText(assumption: Assumption): string | null {
  if (assumption.value === null) return null
  if (assumption.name.endsWith('_fraction')) return formatPercent(assumption.value * 100, 0)
  if (assumption.unit.startsWith('INR')) return formatInr(assumption.value, assumption.value < 10 ? 1 : 0)
  return String(assumption.value)
}

type StageName = PriorityStage['name']

/** The lexicographic priority order, in the order the backend solves it. */
export const PRIORITY_STAGES: Array<{ name: StageName; title: string; minimizes: string; unit: 'kWh' | 'INR' }> = [
  {
    name: 'critical_load',
    title: 'Protect critical load',
    minimizes: 'Critical energy left unserved over the day.',
    unit: 'kWh',
  },
  {
    name: 'non_critical_load',
    title: 'Then flexible load and EV charging',
    minimizes: 'Flexible energy left unserved plus the EV shortfall, without giving up any critical load.',
    unit: 'kWh',
  },
  {
    name: 'end_of_day_battery',
    title: 'Then the end-of-day battery',
    minimizes: 'How far the battery ends below its end-of-day requirement, keeping both load results.',
    unit: 'kWh',
  },
  {
    name: 'economic',
    title: 'Then cost',
    minimizes: 'Energy and demand charges, carbon penalty and battery wear, keeping all three results above.',
    unit: 'INR',
  },
]
