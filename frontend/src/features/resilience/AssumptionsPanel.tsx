import type { Assumption, OptimizationRunResponse } from '../../api/types'
import { formatEnergy, formatInr, formatPercent, formatPower } from '../../domain/format'

const KIND_LABEL: Record<Assumption['kind'], string> = {
  billing_assumption: 'Billing assumption',
  cost_assumption: 'Cost assumption',
  objective_only: 'Steers the optimizer only',
  scenario_data: 'Scenario data',
  resilience_assumption: 'Resilience assumption',
}

function valueText(assumption: Assumption): string | null {
  if (assumption.value === null) return null
  if (assumption.name.endsWith('_fraction')) return formatPercent(assumption.value * 100, 0)
  if (assumption.unit.startsWith('INR')) return formatInr(assumption.value, assumption.value < 10 ? 1 : 0)
  return String(assumption.value)
}

/** How to read the results: the limits of the simulation, then the backend's own notes. */
export function AssumptionsPanel({ run }: { run: OptimizationRunResponse }) {
  const battery = run.scenario.battery
  const resilience = run.scenario.resilience
  const usable = battery.capacity_kwh * (battery.max_soc_fraction - battery.min_soc_fraction)
  const foresight = run.assumptions.find((a) => a.name === 'perfect_foresight')

  const reading: Array<[string, string]> = [
    [
      'A simulation, not a measurement',
      'Every value on this page comes from a synthetic, deterministic scenario run through the optimizer. GridWise is not connected to campus equipment and controls nothing.',
    ],
    [
      'The optimizer sees the outage coming',
      foresight?.description ??
        'The optimizer knows the outage hours and solar reduction in advance; the baseline reacts only once the grid is down.',
    ],
    [
      'Battery limits',
      `${formatEnergy(battery.capacity_kwh, 0)} capacity, used between ${formatPercent(battery.min_soc_fraction * 100, 0)} and ${formatPercent(battery.max_soc_fraction * 100, 0)} (${formatEnergy(usable, 0)} usable), at most ${formatPower(battery.max_discharge_kw, 0)} discharge and ${formatPower(battery.max_charge_kw, 0)} charge, ${formatPercent(battery.charge_efficiency * battery.discharge_efficiency * 100)} round trip.`,
    ],
    [
      'Load shedding',
      resilience.allow_load_shedding
        ? `${formatPercent(resilience.critical_load_fraction * 100, 0)} of building demand is treated as critical in every hour. Load is shed only when supply is physically short, never to save money.`
        : 'Load shedding is disabled for this scenario: every kWh must be served or the scenario is reported as infeasible.',
    ],
  ]

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div>
        <p className="text-sm font-medium text-fg">How to read these results</p>
        <dl className="mt-3 space-y-3">
          {reading.map(([title, text]) => (
            <div key={title}>
              <dt className="text-sm text-fg">{title}</dt>
              <dd className="mt-0.5 text-sm leading-relaxed text-fg-muted">{text}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-5 text-sm font-medium text-fg">Assumptions in this run</p>
        <ul className="mt-2 divide-y divide-line">
          {run.assumptions.map((assumption) => {
            const value = valueText(assumption)
            return (
              <li key={assumption.name} className="py-2">
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                  <span className="font-mono text-xs text-fg-muted">{assumption.name}</span>
                  {value && <span className="text-fg tabular">{value}</span>}
                </p>
                <p className="mt-0.5 text-xs text-fg-subtle">
                  {KIND_LABEL[assumption.kind]}. {assumption.description}
                </p>
              </li>
            )
          })}
        </ul>
      </div>
      <div>
        <p className="text-sm font-medium text-fg">Notes from the backend ({run.warnings.length})</p>
        {run.warnings.length === 0 ? (
          <p className="mt-2 text-sm text-fg-muted">The backend reported no warnings for this run.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {run.warnings.map((warning) => (
              <li
                key={warning}
                className="rounded-control border border-line bg-ink-950/40 px-3 py-2 text-xs leading-relaxed text-fg-muted"
              >
                {warning}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
