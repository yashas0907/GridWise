import { TriangleExclamationPoint } from 'lucide-react'
import type { OptimizationRunResponse } from '../../api/types'
import { Panel, SolverStatusPill, StatusPill } from '../../design'
import { formatDuration, formatEnergy, formatInr } from '../../domain/format'
import { classifyWarnings } from '../../domain/performance'
import { ASSUMPTION_KIND_LABEL, assumptionValueText, PRIORITY_STAGES } from '../resilience/model'
import { CampusAssets, DetailRow } from './CampusAssets'

const disclosure = 'group rounded-control border border-line bg-ink-950/40'
const summaryClass = 'cursor-pointer list-none px-3 py-2 text-sm text-fg-muted hover:text-fg'

/**
 * How the result was produced and how far to trust it: the solver, the priority stages, the
 * independent physics check, the backend's operational warnings, and the assumptions.
 */
export function OptimizationSummary({ run }: { run: OptimizationRunResponse }) {
  const { solver, validation } = run
  const { operational, tradeOffs } = classifyWarnings(run.warnings)
  const stages = new Map(solver.priority_stages.map((stage) => [stage.name, stage]))
  const lexicographic = solver.method === 'lexicographic' && solver.priority_stages.length > 0

  return (
    <Panel title="Optimization summary" description="How this schedule was found, and the independent check of its physics.">
      <dl className="divide-y divide-line">
        <DetailRow label="Solver">
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            <SolverStatusPill status={solver.status} />
            {solver.status === 'optimal' && !solver.proven_optimal && <StatusPill tone="caution">Not proven</StatusPill>}
          </span>
        </DetailRow>
        <DetailRow label="Method">
          {lexicographic ? `Priority order, ${solver.priority_stages.length} stages` : 'Single economic solve'}
        </DetailRow>
        <DetailRow label="Solve time">{formatDuration(solver.solve_time_ms)}</DetailRow>
        <DetailRow label="Backend time, including the baseline and checks">{formatDuration(run.execution_time_ms)}</DetailRow>
        <DetailRow label="Model size">
          {solver.num_variables} variables, {solver.num_binary_variables} binary, {solver.num_constraints} constraints
        </DetailRow>
        <DetailRow label="Independent validation">
          {validation.optimized_schedule_valid ? (
            <StatusPill tone="positive">
              Passed {validation.checks.length} {validation.checks.length === 1 ? 'check' : 'checks'}
            </StatusPill>
          ) : (
            <StatusPill tone="critical">Failed</StatusPill>
          )}
        </DetailRow>
        <DetailRow label="Baseline schedule">
          {run.baseline_feasible && run.baseline_violations.length === 0 ? (
            'Physically valid'
          ) : (
            <StatusPill tone="caution">{run.baseline_violations.length} violations</StatusPill>
          )}
        </DetailRow>
      </dl>

      {lexicographic && (
        <div className="mt-5">
          <h3 className="text-sm font-medium text-fg">Priority stages</h3>
          <ol className="mt-2 space-y-1.5">
            {PRIORITY_STAGES.map((stage, index) => {
              const measured = stages.get(stage.name)
              const value =
                measured?.objective_value == null
                  ? '—'
                  : stage.unit === 'kWh'
                    ? formatEnergy(measured.objective_value)
                    : formatInr(measured.objective_value)
              return (
                <li key={stage.name} className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="min-w-0 text-fg-muted">
                    <span className="mr-2 text-xs text-fg-subtle tabular">{index + 1}</span>
                    {stage.title}
                  </span>
                  <span className="shrink-0 text-fg tabular">
                    <span className="sr-only">Optimum: </span>
                    {value}
                  </span>
                </li>
              )
            })}
          </ol>
          <p className="mt-2 text-xs text-fg-subtle">
            Each stage keeps the optimum of the one before it, so cost is never traded against critical load.
          </p>
        </div>
      )}

      <div className="mt-5">
        <h3 className="text-sm font-medium text-fg">Operational notes ({operational.length})</h3>
        {operational.length === 0 ? (
          <p className="mt-2 text-sm text-fg-muted">No operational warnings for this run.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {operational.map((warning) => (
              <li
                key={warning}
                className="flex gap-2 rounded-control border border-warning/25 bg-warning/5 px-3 py-2 text-xs leading-relaxed text-fg-muted"
              >
                <TriangleExclamationPoint aria-hidden size={14} className="mt-0.5 shrink-0 text-warning" />
                <span>{warning}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 space-y-2">
        {tradeOffs.length > 0 && (
          <details className={disclosure}>
            <summary className={summaryClass}>
              {tradeOffs.length} {tradeOffs.length === 1 ? 'metric' : 'metrics'} where the optimized schedule is worse than the baseline
            </summary>
            <ul className="space-y-2 border-t border-line px-3 py-3 text-xs leading-relaxed text-fg-muted">
              {tradeOffs.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </details>
        )}
        <details className={disclosure}>
          <summary className={summaryClass}>{run.assumptions.length} assumptions in this run</summary>
          <ul className="divide-y divide-line border-t border-line px-3">
            {run.assumptions.map((assumption) => {
              const value = assumptionValueText(assumption)
              return (
                <li key={assumption.name} className="py-2">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                    <span className="font-mono text-xs text-fg-muted">{assumption.name}</span>
                    {value && <span className="text-fg tabular">{value}</span>}
                  </p>
                  <p className="mt-0.5 text-xs text-fg-subtle">
                    {ASSUMPTION_KIND_LABEL[assumption.kind]}. {assumption.description}
                  </p>
                </li>
              )
            })}
          </ul>
        </details>
        <details className={disclosure}>
          <summary className={summaryClass}>Scenario inputs</summary>
          <div className="border-t border-line px-3">
            <CampusAssets scenario={run.scenario} />
          </div>
        </details>
      </div>
    </Panel>
  )
}
