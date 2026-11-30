import type { OptimizationRunResponse } from '../../api/types'
import { formatEnergy, formatPercent, formatPower } from '../../domain/format'
import { ASSUMPTION_KIND_LABEL as KIND_LABEL, assumptionValueText as valueText } from './model'

/** How to read the results: the limits of the simulation, then the backend's own notes. */
export function AssumptionsPanel({ run }: { run: OptimizationRunResponse }) {
  const battery = run.scenario.battery
  const resilience = run.scenario.resilience
  const usable = battery.capacity_kwh * (battery.max_soc_fraction - battery.min_soc_fraction)
  const foresight = run.assumptions.find((a) => a.name === 'perfect_foresight')

  const reading: Array<[string, string]> = [
    [
      'A simulation, not a measurement',
      'Every number here comes from a simulated example campus. GridWise isn’t connected to real equipment.',
    ],
    [
      'GridWise knows the blackout is coming',
      foresight?.description ??
        'GridWise is told the blackout hours and cloudy hours in advance; without GridWise, the campus only reacts once the power is gone.',
    ],
    [
      'Battery limits',
      `Holds ${formatEnergy(battery.capacity_kwh, 0)}, kept between ${formatPercent(battery.min_soc_fraction * 100, 0)} and ${formatPercent(battery.max_soc_fraction * 100, 0)} full (${formatEnergy(usable, 0)} usable). Gives at most ${formatPower(battery.max_discharge_kw, 0)} and fills at most ${formatPower(battery.max_charge_kw, 0)}; it keeps ${formatPercent(battery.charge_efficiency * battery.discharge_efficiency * 100)} of the energy put in.`,
    ],
    [
      'Pausing power',
      resilience.allow_load_shedding
        ? `${formatPercent(resilience.critical_load_fraction * 100, 0)} of what the buildings need counts as essential in every hour. Power is paused only when there is truly not enough, never to save money.`
        : 'Pausing power is turned off for this scenario: every kWh must be delivered, or the scenario is reported as impossible.',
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
