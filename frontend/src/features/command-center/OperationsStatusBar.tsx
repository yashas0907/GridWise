import { Clock } from 'lucide-react'
import type { OptimizationRunResponse, PresetId, PresetSummary } from '../../api/types'
import { ConnectionIndicator } from '../../app/ConnectionIndicator'
import { SegmentedControl, Skeleton, SolverStatusPill, StatusPill } from '../../design'
import { formatClockTime, formatDuration } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { PresetSelect } from '../shared/PresetSelect'
import { SCHEDULE_VIEWS } from '../shared/useScenarioParams'

interface OperationsStatusBarProps {
  presets: PresetSummary[]
  presetId: PresetId
  onPreset: (id: PresetId) => void
  view: ScheduleView
  onView: (view: ScheduleView) => void
  run: OptimizationRunResponse | undefined
  /** When this browser received the result (TanStack Query's dataUpdatedAt), 0 if never. */
  receivedAt: number
  pending: boolean
}

/** "Proven optimal" only when the solver both returned optimal and proved it. */
function SolverState({ run }: { run: OptimizationRunResponse }) {
  const { status, proven_optimal: proven } = run.solver
  if (status === 'optimal' && !proven) return <StatusPill tone="caution">Optimal, not proven</StatusPill>
  return <SolverStatusPill status={status} />
}

/**
 * What is shown and how far to trust it: backend health, scenario, schedule, solver, the
 * independent physics check, and when this browser received the result.
 */
export function ScenarioControls({ presets, presetId, onPreset, view, onView }: Pick<OperationsStatusBarProps, 'presets' | 'presetId' | 'onPreset' | 'view' | 'onView'>) {
  return (
    <section aria-label="Choose a scenario" className="rounded-panel border border-line bg-surface-900 px-5 py-4">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <PresetSelect presets={presets} value={presetId} onChange={onPreset} className="min-w-0 flex-1" />
        <SegmentedControl label="Show the day" options={SCHEDULE_VIEWS} value={view} onChange={onView} size="md" className="self-start lg:self-auto" />
      </div>
    </section>
  )
}

/** The trust details: server, physics check, data source, plan quality and timing. */
export function OperationsStatusBar({ run, receivedAt, pending }: Pick<OperationsStatusBarProps, 'run' | 'receivedAt' | 'pending'>) {
  return (
    <section aria-label="Operations status" className="rounded-panel border border-line bg-surface-900 px-5 py-4">
      <dl className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <div className="flex items-center gap-2">
          <dt className="text-fg-subtle">Server</dt>
          <dd>
            <ConnectionIndicator />
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="text-fg-subtle">Physics check</dt>
          <dd>
            {run ? (
              run.validation.optimized_schedule_valid ? (
                <StatusPill tone="positive" title={`Tolerance ${run.validation.tolerance}`}>
                  Passed {run.validation.checks.length} {run.validation.checks.length === 1 ? 'check' : 'checks'}
                </StatusPill>
              ) : (
                <StatusPill tone="critical">Failed</StatusPill>
              )
            ) : pending ? (
              <Skeleton className="h-5 w-28 rounded-full" />
            ) : (
              '—'
            )}
          </dd>
        </div>
        <div className="flex items-center gap-2">
          <dt className="sr-only">Data</dt>
          <dd className="font-medium text-fg-muted">Simulated example data</dd>
        </div>
      </dl>

      {/* Solver detail matters to experts, not to a first read: one click away. */}
      <details className="group mt-2 text-xs">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-control text-fg-subtle hover:text-fg [&::-webkit-details-marker]:hidden">
          <span aria-hidden className="transition-transform group-open:rotate-90">›</span>
          Technical details
        </summary>
        <dl className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2 pl-3">
          <div className="flex items-center gap-2">
            <dt className="text-fg-subtle">Plan quality</dt>
            <dd>{run ? <SolverState run={run} /> : pending ? <Skeleton className="h-5 w-24 rounded-full" /> : '—'}</dd>
          </div>
          {run && receivedAt > 0 && (
            <div className="flex items-center gap-2 text-fg-subtle">
              <dt className="inline-flex items-center gap-1.5">
                <Clock aria-hidden size={13} />
                Plan received
              </dt>
              <dd className="text-fg-muted tabular">
                {formatClockTime(receivedAt)}
                <span className="text-fg-subtle"> · took {formatDuration(run.execution_time_ms)} to plan</span>
              </dd>
            </div>
          )}
        </dl>
      </details>
    </section>
  )
}
