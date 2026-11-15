import { CircleExclamationPoint, FlaskConical, ScrollText, TriangleExclamationPoint } from 'lucide-react'
import type { UseQueryResult } from '@tanstack/react-query'
import { ApiError } from '../../api/errors'
import type { OptimizationRunResponse } from '../../api/types'
import { DeltaBadge, EmptyState, ErrorPanel, Panel, SegmentedControl, Skeleton, SolverStatusPill, StatusPill } from '../../design'
import { formatDuration } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { DispatchBoard } from '../dispatch/DispatchBoard'
import { OptimizationSummary } from '../command-center/OptimizationSummary'
import { PerformanceKpis } from '../command-center/PerformanceKpis'
import { ResilienceSnapshot } from '../command-center/ResilienceSnapshot'
import { TwinHero } from '../command-center/TwinHero'
import { SCHEDULE_VIEWS } from '../shared/useScenarioParams'
import {
  detailRows,
  explainSchedule,
  formatControl,
  impactRows,
  SPEC_BY_KEY,
  STUDIO_BASES,
  type StudioControls,
} from './studioModel'
import type { Submission } from './useStudio'

type RunResult = UseQueryResult<OptimizationRunResponse, Error>

interface StudioResultsProps {
  submission: Submission | null
  submittedControls: StudioControls | null
  result: RunResult
  baseResult: RunResult
  needsBaseRun: boolean
  upToDate: boolean
  view: ScheduleView
  hour: number
  setView: (view: ScheduleView) => void
  setHour: (hour: number) => void
  /** Present when the last run failed because an outage needs load shedding that is off. */
  onAllowShedding?: () => void
}

/** What the Studio cannot do, said once, plainly. */
function Limits() {
  return (
    <ul className="mt-3 list-disc space-y-1 pl-5 text-left text-xs leading-relaxed text-fg-subtle">
      <li>Flexible load can be shed, not shifted to other hours.</li>
      <li>No grid export, no hourly critical share, and no end-of-day battery target other than “at least the starting charge”.</li>
      <li>One simulated day on synthetic data: no live telemetry, no solver progress, no saved run history.</li>
      <li>Custom runs stay in the Studio; the Digital Twin and Resilience Center show the presets only.</li>
    </ul>
  )
}

function Header({ submission, run, upToDate }: { submission: Submission; run: OptimizationRunResponse; upToDate: boolean }) {
  return (
    <section aria-label="Run details" className="rounded-panel border border-line bg-surface-900 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-fg-subtle">Results for</p>
          <h2 className="text-[15px] font-semibold text-fg">{run.scenario_name}</h2>
          <p className="mt-1 text-xs text-fg-muted">
            Base: {STUDIO_BASES[submission.baseId].label}.{' '}
            {submission.changes.length === 0
              ? 'No inputs changed: this is the base scenario’s own result.'
              : `${submission.changes.length} ${submission.changes.length === 1 ? 'input' : 'inputs'} changed: ${submission.changes.map((key) => SPEC_BY_KEY[key].label).join(', ')}.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <SolverStatusPill status={run.solver.status} />
          {run.validation.optimized_schedule_valid && <StatusPill tone="positive">Passed {run.validation.checks.length} checks</StatusPill>}
          <span className="text-fg-subtle tabular">backend {formatDuration(run.execution_time_ms)}</span>
        </div>
      </div>
      {!upToDate && (
        <p className="mt-3 rounded-control border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning" role="status">
          Your draft has changed since this run. These results still show the last run; press Run optimization to update them.
        </p>
      )}
    </section>
  )
}

/** The backend's own warning when the rule-based baseline breaks a constraint. */
function InfeasibleBaseline({ run }: { run: OptimizationRunResponse }) {
  if (run.baseline_feasible) return null
  const notes = run.warnings.filter((warning) => warning.startsWith('Baseline schedule:') || warning.startsWith('The baseline breaks'))
  return (
    <section
      role="alert"
      aria-label="Baseline is not a valid reference"
      className="rounded-panel border border-danger/40 bg-danger/5 px-5 py-4 text-sm"
    >
      <p className="flex items-center gap-2 font-semibold text-danger">
        <TriangleExclamationPoint aria-hidden size={16} />
        The baseline is infeasible: every comparison below is against an infeasible reference
      </p>
      <p className="mt-1 text-fg-muted">
        The rule-based baseline does not obey every constraint (for example the grid import limit), so the differences are not savings.
        The optimized schedule itself passed all validation checks.
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fg-muted">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </section>
  )
}

function DetailTable({ run }: { run: OptimizationRunResponse }) {
  return (
    <Panel
      title="More results"
      description={
        run.baseline_feasible
          ? 'Baseline against optimized for the same scenario. Badges use the backend’s own comparisons.'
          : 'Baseline against optimized for the same scenario. The baseline breaks a constraint, so these differences are not savings.'
      }
    >
      <div tabIndex={0} role="region" aria-label="Further results, scrollable" className="overflow-x-auto">
        <table className="w-full text-sm" aria-label="Further results, baseline against optimized">
          <thead>
            <tr className="text-xs text-fg-subtle">
              <th scope="col" className="py-1.5 pr-3 text-left font-normal">
                Metric
              </th>
              <th scope="col" className="px-3 py-1.5 text-right font-normal">
                Baseline
              </th>
              <th scope="col" className="px-3 py-1.5 text-right font-normal">
                Optimized
              </th>
              <th scope="col" className="py-1.5 pl-3 text-right font-normal">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            {detailRows(run).map((row) => (
              <tr key={row.label} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                  {row.label}
                  {row.note && <span className="block text-[11px] text-fg-subtle">{row.note}</span>}
                </th>
                <td className="whitespace-nowrap px-3 py-2 text-right text-fg-muted tabular">{row.baseline}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right text-fg tabular">{row.optimized}</td>
                <td className="whitespace-nowrap py-2 pl-3 text-right">
                  {row.comparison ? (
                    <DeltaBadge comparison={row.comparison} formatAbsolute={row.formatAbsolute} />
                  ) : (
                    <span className="text-xs text-fg-subtle">No verdict</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

function Impact({ result, base, baseLabel }: { result: OptimizationRunResponse; base: RunResult; baseLabel: string }) {
  return (
    <Panel
      title="Your changes against the base scenario"
      description={`What your edits change: your scenario against “${baseLabel}”, both optimized, in two separate backend runs. Not the optimizer’s saving, which is shown above.`}
    >
      {base.isPending ? (
        <div aria-busy aria-label="Running the base scenario" className="space-y-2">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      ) : base.isError ? (
        <ErrorPanel error={base.error} onRetry={() => void base.refetch()} />
      ) : (
        <div tabIndex={0} role="region" aria-label="Your scenario against the base scenario, scrollable" className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Your scenario against the base scenario, both optimized">
            <thead>
              <tr className="text-xs text-fg-subtle">
                <th scope="col" className="py-1.5 pr-3 text-left font-normal">
                  Metric
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-normal">
                  Base
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-normal">
                  Yours
                </th>
                <th scope="col" className="py-1.5 pl-3 text-right font-normal">
                  Change
                </th>
              </tr>
            </thead>
            <tbody>
              {impactRows(result, base.data).map((row) => (
                <tr key={row.label} className="border-t border-line">
                  <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                    {row.label}
                  </th>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-fg-muted tabular">{row.base}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right text-fg tabular">{row.custom}</td>
                  <td className="whitespace-nowrap py-2 pl-3 text-right">
                    {row.change.delta === null ? (
                      <span className="text-xs text-fg-subtle">—</span>
                    ) : row.change.verdict === 'neutral' ? (
                      <span className="text-xs text-fg-muted tabular">
                        {row.change.delta > 0 ? '+' : row.change.delta < 0 ? '−' : ''}
                        {row.formatChange(Math.abs(row.change.delta))}, no verdict
                      </span>
                    ) : (
                      <DeltaBadge
                        comparison={{ baseline: row.change.baseline ?? 0, absolute_change: row.change.delta, verdict: row.change.verdict }}
                        display={row.display}
                        formatAbsolute={row.formatChange}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function Explanation({ run }: { run: OptimizationRunResponse }) {
  return (
    <Panel
      title="Why the schedule looks like this"
      description="Schedule-based explanation — generated from optimization results using fixed rules, not an AI model."
    >
      <ul className="space-y-2">
        {explainSchedule(run).map((sentence) => (
          <li key={sentence} className="flex gap-2 text-sm leading-relaxed text-fg-muted">
            <ScrollText aria-hidden size={15} className="mt-0.5 shrink-0 text-fg-subtle" />
            <span>{sentence}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

/** For an infeasible outage with shedding off: the likely cause, and a choice the user makes. */
function InfeasibleGuidance({ submittedControls, onAllowShedding }: { submittedControls: StudioControls | null; onAllowShedding?: () => void }) {
  if (!submittedControls || submittedControls.loadShedding || submittedControls.outageHours.length === 0) return null
  return (
    <div className="rounded-panel border border-warning/30 bg-warning/5 px-5 py-4 text-sm">
      <p className="flex items-center gap-2 font-semibold text-warning">
        <CircleExclamationPoint aria-hidden size={16} />
        Likely cause: a grid outage with load shedding not allowed
      </p>
      <p className="mt-1 leading-relaxed text-fg-muted">
        The grid is down for {formatControl('outageHours', submittedControls.outageHours)} and load shedding is not allowed, so every kWh must
        still be served from solar and the battery. When that is physically impossible, no schedule exists. Allowing load shedding lets the
        optimizer serve critical load first and report exactly what cannot be served. GridWise will not change this for you.
      </p>
      {onAllowShedding && (
        <button
          type="button"
          onClick={onAllowShedding}
          className="mt-3 rounded-control border border-warning/50 px-3 py-1.5 text-xs font-medium text-fg hover:bg-warning/10"
        >
          Allow load shedding in my draft
        </button>
      )}
    </div>
  )
}

/** Everything right of the controls: nothing until the first run, then that run's results. */
export function StudioResults({
  submission,
  submittedControls,
  result,
  baseResult,
  needsBaseRun,
  upToDate,
  view,
  hour,
  setView,
  setHour,
  onAllowShedding,
}: StudioResultsProps) {
  if (!submission) {
    return (
      <div className="rounded-hero border border-line bg-surface-800/40 p-6">
        <EmptyState
          icon={<FlaskConical aria-hidden size={20} />}
          title="Change the inputs, then run the optimizer"
          description="Nothing runs while you edit. Press Run optimization to send your scenario to the backend; the results, the comparison with the base scenario and the schedule appear here."
        />
        <Limits />
      </div>
    )
  }

  if (result.isPending) {
    return (
      <div className="space-y-4" aria-busy aria-label="Solving">
        <p className="rounded-panel border border-line bg-surface-900 px-5 py-4 text-sm text-fg-muted" role="status">
          Solving on the backend. The solver does not report progress; a run usually takes well under a second and is stopped after 25
          seconds.
        </p>
        <Skeleton className="h-28 w-full rounded-panel" />
        <Skeleton className="h-64 w-full rounded-panel" />
      </div>
    )
  }

  if (result.isError) {
    const infeasible = result.error instanceof ApiError && result.error.kind === 'infeasible'
    return (
      <div className="space-y-4">
        <ErrorPanel error={result.error} onRetry={() => void result.refetch()} />
        {result.error instanceof ApiError && result.error.kind === 'validation' && (
          <p className="text-xs text-fg-subtle">The fields the backend rejected are marked on the controls.</p>
        )}
        {infeasible && <InfeasibleGuidance submittedControls={submittedControls} onAllowShedding={onAllowShedding} />}
      </div>
    )
  }

  const run = result.data
  const sheddingOn = run.scenario.resilience.allow_load_shedding
  return (
    <div className="space-y-5">
      <Header submission={submission} run={run} upToDate={upToDate} />
      <InfeasibleBaseline run={run} />
      <DispatchBoard
        run={run}
        view={view}
        hour={hour}
        onHour={setHour}
        description={`Every hour of the ${view} schedule for the scenario you ran: what supplied the campus above the axis, what used it below. The dashed line is the other schedule’s grid import. Hover or select an hour to inspect it.`}
        actions={<SegmentedControl label="Schedule shown" options={SCHEDULE_VIEWS} value={view} onChange={setView} />}
      />
      {/* Two different comparisons, each named for what it measures. */}
      <section aria-labelledby="studio-vs-rules" className="space-y-2">
        <div>
          <h3 id="studio-vs-rules" className="text-[15px] font-semibold text-fg">
            Optimizer against simple rules
          </h3>
          <p className="text-xs leading-relaxed text-fg-muted">
            Your scenario only: the optimized schedule against a simple rule-based baseline run on the same inputs. This is what the
            optimizer adds, not what your edits change.
          </p>
        </div>
        <PerformanceKpis run={run} layout="pane" />
      </section>
      {needsBaseRun && <Impact result={run} base={baseResult} baseLabel={STUDIO_BASES[submission.baseId].label} />}
      <DetailTable run={run} />
      <Explanation run={run} />
      <TwinHero key={submission.key} run={run} view={view} hour={hour} setHour={setHour} search={null} scenarioLabel={run.scenario_name} />
      {sheddingOn && <ResilienceSnapshot run={run} preset={undefined} search={null} />}
      <OptimizationSummary run={run} />
    </div>
  )
}
