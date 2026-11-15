import type { OptimizationRunResponse } from '../../api/types'
import { cn, SolverStatusPill } from '../../design'
import { formatDuration, formatEnergy, formatHourSpans, formatInr } from '../../domain/format'
import { criticalPowerLowerBound } from '../../domain/resilience'
import { PRIORITY_STAGES as STAGES } from './model'

/**
 * The lexicographic sequence the backend actually ran. Stage optima are shown only when the
 * solver reported them; otherwise the priority order is explained without numbers.
 */
export function PriorityProof({ run }: { run: OptimizationRunResponse }) {
  const { solver } = run
  const byName = new Map(solver.priority_stages.map((stage) => [stage.name, stage]))
  const lexicographic = solver.method === 'lexicographic' && solver.priority_stages.length > 0
  const bound = criticalPowerLowerBound(run)
  const critical = byName.get('critical_load')
  const hasOutage = run.scenario.grid.availability.some((available) => !available)

  return (
    <div className="space-y-5">
      <p className="text-sm leading-relaxed text-fg-muted">
        Critical loads (labs, servers, medical and safety systems) come first because losing them has consequences
        that money cannot offset. So the solver does not weigh them against cost with a penalty: it solves four
        problems in order, and each one must keep the result of the one before it.
      </p>

      <ol className="space-y-0">
        {STAGES.map((stage, index) => {
          const measured = byName.get(stage.name)
          const value =
            measured?.objective_value == null
              ? null
              : stage.unit === 'kWh'
                ? formatEnergy(measured.objective_value)
                : formatInr(measured.objective_value)
          return (
            <li key={stage.name} className="relative flex gap-4 pb-5 last:pb-0">
              {index < STAGES.length - 1 && (
                <span aria-hidden className="absolute bottom-0 left-[13px] top-7 w-px bg-line-strong" />
              )}
              <span
                aria-hidden
                className={cn(
                  'relative z-10 flex size-7 shrink-0 items-center justify-center rounded-control border text-xs font-semibold',
                  index === 0 ? 'border-accent/60 bg-accent/10 text-accent' : 'border-line-strong bg-surface-800 text-fg-muted',
                )}
              >
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <p className="text-sm font-medium text-fg">{stage.title}</p>
                  {lexicographic && value !== null && (
                    <p className="text-sm font-semibold text-fg tabular">
                      <span className="sr-only">Optimum: </span>
                      {value}
                    </p>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-fg-muted">{stage.minimizes}</p>
                {lexicographic && stage.name === 'economic' && (
                  <p className="mt-1 text-xs text-fg-subtle tabular">
                    Made up of the total billed cost {formatInr(run.optimized_metrics.total_billed_cost_inr)}, battery wear{' '}
                    {formatInr(run.optimized_metrics.battery_wear_cost_inr)} and the carbon penalty {formatInr(run.optimized_metrics.carbon_penalty_inr)}.
                  </p>
                )}
                {lexicographic && measured && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                    <SolverStatusPill status={measured.status} />
                    solved in {formatDuration(measured.solve_time_ms)}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      {!lexicographic && (
        <p className="rounded-control border border-line bg-ink-950/40 p-3 text-sm text-fg-muted">
          This run used a single economic solve because load shedding is disabled for the scenario, so no stage values
          exist to show. The order above is how priorities are applied when shedding is allowed.
        </p>
      )}

      {lexicographic && critical?.objective_value != null && hasOutage && (
        <div className="rounded-control border border-line bg-ink-950/40 p-3 text-sm leading-relaxed text-fg-muted">
          <p className="font-medium text-fg">Check against physics</p>
          {bound.kwh > 0.05 ? (
            <p className="mt-1">
              In {formatHourSpans(bound.hours)} the critical demand is larger than the available solar plus the
              battery's maximum discharge power, so at least {formatEnergy(bound.kwh)} of critical load cannot be served
              by any schedule.{' '}
              {Math.abs(critical.objective_value - bound.kwh) <= 0.05
                ? `The solver's minimum, ${formatEnergy(critical.objective_value)}, equals this limit.`
                : `The solver's minimum, ${formatEnergy(critical.objective_value)}, is higher because the battery's stored energy runs out as well.`}
            </p>
          ) : critical.objective_value > 0.05 ? (
            <p className="mt-1">
              No single outage hour exceeds solar plus the battery's power limit, so the{' '}
              {formatEnergy(critical.objective_value)} shortfall comes from stored energy running out over the outage.
            </p>
          ) : (
            <p className="mt-1">Solar and the battery can cover all critical demand during the outage.</p>
          )}
        </div>
      )}

      <p className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
        Overall: <SolverStatusPill status={solver.status} /> total solve time {formatDuration(solver.solve_time_ms)}
      </p>
    </div>
  )
}
