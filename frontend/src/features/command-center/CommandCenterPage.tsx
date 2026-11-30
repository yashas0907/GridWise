import { presetRunRequest, usePresets, useRun } from '../../api/queries'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { EmptyState, ErrorPanel, MoreDetails, Skeleton } from '../../design'
import type { OptimizationRunResponse } from '../../api/types'
import { useScenarioParams } from '../shared/useScenarioParams'
import { DispatchBoard } from '../dispatch/DispatchBoard'
import { OperationsStatusBar, ScenarioControls } from './OperationsStatusBar'
import { OptimizationSummary } from './OptimizationSummary'
import { PerformanceKpis } from './PerformanceKpis'
import { ResilienceSnapshot } from './ResilienceSnapshot'
import { TwinHero } from './TwinHero'
import { situation } from './situation'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'

/**
 * Opens on the scenario shared by every workspace (the normal campus day on a first visit). As
 * a preset run it shares one cached result with the Digital Twin and Resilience Center.
 */

function DashboardSkeleton() {
  return (
    <div className="space-y-5" aria-busy aria-label="Loading the dashboard">
      <Skeleton className="h-28 w-full rounded-panel" />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Skeleton className="h-[520px] w-full rounded-hero" />
        <Skeleton className="h-[520px] w-full rounded-panel" />
      </div>
      <Skeleton className="h-80 w-full rounded-panel" />
    </div>
  )
}

const COPILOT_OWNER = Symbol('command-center')

/** The situation in words: the scenario, what the plan changes, and the trade-off. */
function SituationText({ run }: { run: OptimizationRunResponse }) {
  const s = situation(run)
  return (
    <>
      <p className="text-[19px] leading-snug text-fg">
        {s.scenario} {s.plan}
      </p>
      {/* The bill reason already sits under the bill; the header keeps one trade-off at most. */}
      {s.caveat && <p className="mt-1.5 text-[16px] text-fg-muted">{s.caveat}</p>}
    </>
  )
}

export function CommandCenterPage() {
  const presets = usePresets()
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data)
  // Runs the selected preset as soon as it is known. The backend is deterministic and the
  // request is the one the Twin and Resilience Center use, so each preset is solved once.
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const preset = presets.data?.find((item) => item.id === presetId)
  const nav = NAV_ITEMS.find((item) => item.path === '/command')
  useRegisterCopilotContext(presetTarget('command', presetId, run.data, view, hour), COPILOT_OWNER)

  return (
    <>
      <PageHeader title="Command Center" description={run.data ? <SituationText run={run.data} /> : (nav?.summary ?? '')} />

      <div className="space-y-5">
        {presets.isPending ? (
          <div aria-busy aria-label="Loading scenarios">
            <Skeleton className="h-32 w-full rounded-panel" />
          </div>
        ) : presets.isError ? (
          <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
        ) : presets.data.length === 0 || !presetId ? (
          <EmptyState title="No scenarios available" description="The server sent no scenarios, so there is nothing to plan." />
        ) : (
          <ScenarioControls presets={presets.data} presetId={presetId} onPreset={selectPreset} view={view} onView={setView} />
        )}

        {presetId &&
          (run.isPending ? (
            <DashboardSkeleton />
          ) : run.isError ? (
            <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
          ) : (
            <>
              {/* The essentials: three numbers and the campus. Everything else is one click away. */}
              <PerformanceKpis run={run.data} only={['bill', 'peak', 'carbon']} />

              <TwinHero key={presetId} run={run.data} view={view} hour={hour} setHour={setHour} search={search} />

              <MoreDetails title="More details" hint="Every number, the hour-by-hour chart, blackout protection and how the plan was made.">
                <PerformanceKpis run={run.data} only={['solarShare', 'cycles']} label="More numbers" />
                <DispatchBoard
                  run={run.data}
                  view={view}
                  hour={hour}
                  onHour={setHour}
                  title="The day, hour by hour"
                  description={`Above the line: where the power came from. Below: what used it. Shown ${view === 'optimized' ? 'with' : 'without'} GridWise; the dashed line is grid use ${view === 'optimized' ? 'without' : 'with'} it.`}
                />
                <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
                  <ResilienceSnapshot run={run.data} preset={preset} search={search} />
                  <OptimizationSummary run={run.data} />
                </div>
                <OperationsStatusBar run={run.data} receivedAt={run.dataUpdatedAt} pending={run.isPending} />
              </MoreDetails>
            </>
          ))}
      </div>
    </>
  )
}
