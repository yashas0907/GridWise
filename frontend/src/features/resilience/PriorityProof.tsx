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
        Essential buildings (labs, servers, medical and safety systems) come first, because losing them costs more than
        money. So GridWise never trades them for savings: it plans in four steps, and each step must keep the result of
        the one before it.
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
                      <span className="sr-only">Best result: </span>
                      {value}
                    </p>
                  )}
                </div>
                <p className="mt-0.5 text-sm text-fg-muted">{stage.minimizes}</p>
                {lexicographic && stage.name === 'economic' && (
                  <p className="mt-1 text-xs text-fg-subtle tabular">
                    That is the bill {formatInr(run.optimized_metrics.total_billed_cost_inr)}, plus battery wear{' '}
                    {formatInr(run.optimized_metrics.battery_wear_cost_inr)} and a carbon price of {formatInr(run.optimized_metrics.carbon_penalty_inr)}.
                  </p>
                )}
                {lexicographic && measured && (
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
                    <SolverStatusPill status={measured.status} />
                    in {formatDuration(measured.solve_time_ms)}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>

      {!lexicographic && (
        <p className="rounded-control border border-line bg-ink-950/40 p-3 text-sm text-fg-muted">
          This scenario does not allow pausing power, so GridWise simply found the cheapest plan in one step. The order
          above applies when pausing is allowed.
        </p>
      )}

      {lexicographic && critical?.objective_value != null && hasOutage && (
        <div className="rounded-control border border-line bg-ink-950/40 p-3 text-sm leading-relaxed text-fg-muted">
          <p className="font-medium text-fg">Is this the best possible? A physics check</p>
          {bound.kwh > 0.05 ? (
            <p className="mt-1">
              In {formatHourSpans(bound.hours)} the essential buildings need more than the sun and the battery can give at
              full speed, so at least {formatEnergy(bound.kwh)} of essential power is lost whatever anyone does.{' '}
              {Math.abs(critical.objective_value - bound.kwh) <= 0.05
                ? `GridWise’s loss, ${formatEnergy(critical.objective_value)}, is exactly this limit: nothing could do better.`
                : `GridWise’s loss, ${formatEnergy(critical.objective_value)}, is a bit higher because the battery also runs empty.`}
            </p>
          ) : critical.objective_value > 0.05 ? (
            <p className="mt-1">
              In every blackout hour the sun and battery could keep up, so the{' '}
              {formatEnergy(critical.objective_value)} loss comes from the battery running empty over the blackout.
            </p>
          ) : (
            <p className="mt-1">Solar and the battery can cover the essential buildings for the whole blackout.</p>
          )}
        </div>
      )}

      <p className="flex flex-wrap items-center gap-2 text-xs text-fg-subtle">
        Overall: <SolverStatusPill status={solver.status} /> planned in {formatDuration(solver.solve_time_ms)}
      </p>
    </div>
  )
}
