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
    <Panel title="How the plan was made" description="GridWise’s optimizer searched for the best plan, then a separate check confirmed it obeys every physical limit.">
      <dl className="divide-y divide-line">
        <DetailRow label="Result">
          <span className="inline-flex flex-wrap items-center justify-end gap-2">
            <SolverStatusPill status={solver.status} />
            {solver.status === 'optimal' && !solver.proven_optimal && <StatusPill tone="caution">Not proven</StatusPill>}
          </span>
        </DetailRow>
        <DetailRow label="Method">
          {lexicographic ? `Essentials first, in ${solver.priority_stages.length} steps` : 'Cheapest plan in one step'}
        </DetailRow>
        <DetailRow label="Planning time">{formatDuration(solver.solve_time_ms)}</DetailRow>
        <DetailRow label="Total time, with checks">{formatDuration(run.execution_time_ms)}</DetailRow>
        <DetailRow label="Problem size">
          {solver.num_variables} decisions ({solver.num_binary_variables} on/off), {solver.num_constraints} rules
        </DetailRow>
        <DetailRow label="Physics check">
          {validation.optimized_schedule_valid ? (
            <StatusPill tone="positive">
              Passed {validation.checks.length} {validation.checks.length === 1 ? 'check' : 'checks'}
            </StatusPill>
          ) : (
            <StatusPill tone="critical">Failed</StatusPill>
          )}
        </DetailRow>
        <DetailRow label="Without GridWise">
          {run.baseline_feasible && run.baseline_violations.length === 0 ? (
            'Valid'
          ) : (
            <StatusPill tone="caution">{run.baseline_violations.length} limits broken</StatusPill>
          )}
        </DetailRow>
      </dl>

      {lexicographic && (
        <div className="mt-5">
          <h3 className="text-sm font-medium text-fg">The plan’s priorities, in order</h3>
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
                    <span className="sr-only">Best result: </span>
                    {value}
                  </span>
                </li>
              )
            })}
          </ol>
          <p className="mt-2 text-xs text-fg-subtle">
            Each step keeps the result of the one before, so money is never saved by cutting power to essential buildings.
          </p>
        </div>
      )}

      <div className="mt-5">
        <h3 className="text-sm font-medium text-fg">Things to watch ({operational.length})</h3>
        {operational.length === 0 ? (
          <p className="mt-2 text-sm text-fg-muted">Nothing to watch in this plan.</p>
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
              {tradeOffs.length} {tradeOffs.length === 1 ? 'number' : 'numbers'} where GridWise does worse than no planning
            </summary>
            <ul className="space-y-2 border-t border-line px-3 py-3 text-xs leading-relaxed text-fg-muted">
              {tradeOffs.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </details>
        )}
        <details className={disclosure}>
          <summary className={summaryClass}>{run.assumptions.length} assumptions behind these numbers</summary>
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
          <summary className={summaryClass}>The campus in this scenario</summary>
          <div className="border-t border-line px-3">
            <CampusAssets scenario={run.scenario} />
          </div>
        </details>
      </div>
    </Panel>
  )
}
