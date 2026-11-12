import { presetRunRequest, usePresets, useRun } from '../../api/queries'
import type { PresetId } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { EmptyState, ErrorPanel, Skeleton, StatusPill } from '../../design'
import { useScenarioParams } from '../shared/useScenarioParams'
import { EnergyOverview } from './EnergyOverview'
import { OperationsStatusBar } from './OperationsStatusBar'
import { OptimizationSummary } from './OptimizationSummary'
import { PerformanceKpis } from './PerformanceKpis'
import { ResilienceSnapshot } from './ResilienceSnapshot'
import { TwinHero } from './TwinHero'
import { WorkspaceLinks } from './WorkspaceLinks'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'

/**
 * Opens on the normal campus day. Its economics are identical to the backend's default run,
 * and as a preset it shares one cached result with the Digital Twin and Resilience Center.
 */
const DEFAULT_PRESET: PresetId = 'normal_day'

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

export function CommandCenterPage() {
  const presets = usePresets()
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data, DEFAULT_PRESET)
  // Runs the selected preset as soon as it is known. The backend is deterministic and the
  // request is the one the Twin and Resilience Center use, so each preset is solved once.
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const preset = presets.data?.find((item) => item.id === presetId)
  const nav = NAV_ITEMS.find((item) => item.path === '/')
  useRegisterCopilotContext(presetTarget('command', presetId, run.data, view, hour), COPILOT_OWNER)

  return (
    <>
      <PageHeader
        title="Command Center"
        description={nav?.summary ?? ''}
        context={<StatusPill tone="neutral">Simulated scenarios, synthetic data</StatusPill>}
      />

      <div className="space-y-5">
        {presets.isPending ? (
          <div aria-busy aria-label="Loading scenarios">
            <Skeleton className="h-32 w-full rounded-panel" />
          </div>
        ) : presets.isError ? (
          <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
        ) : presets.data.length === 0 || !presetId ? (
          <EmptyState title="No scenarios available" description="The backend returned no presets, so there is nothing to optimize." />
        ) : (
          <OperationsStatusBar
            presets={presets.data}
            presetId={presetId}
            onPreset={selectPreset}
            view={view}
            onView={setView}
            run={run.data}
            receivedAt={run.data ? run.dataUpdatedAt : 0}
            pending={run.isPending}
          />
        )}

        {presetId &&
          (run.isPending ? (
            <DashboardSkeleton />
          ) : run.isError ? (
            <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
          ) : (
            <>
              <PerformanceKpis run={run.data} />

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <TwinHero key={presetId} run={run.data} view={view} hour={hour} setHour={setHour} search={search} />
                <ResilienceSnapshot run={run.data} preset={preset} search={search} />
              </div>

              <EnergyOverview run={run.data} view={view} hour={hour} onHour={setHour} />

              <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                <OptimizationSummary run={run.data} />
                <WorkspaceLinks search={search} />
              </div>
            </>
          ))}
      </div>
    </>
  )
}
