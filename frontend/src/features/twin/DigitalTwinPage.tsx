import { Activity } from 'lucide-react'
import { useId } from 'react'
import { Link, useSearchParams } from 'react-router'
import { presetRunRequest, usePresets, useRun } from '../../api/queries'
import type { OptimizationRunResponse, PresetId } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import {
  EmptyState,
  ErrorPanel,
  Panel,
  SegmentedControl,
  Skeleton,
  StatusPill,
  useMediaQuery,
  useReducedMotion,
} from '../../design'
import type { ScheduleView } from '../../domain/resilience'
import { dayMarkers, maxFlowKw, twinHour, type TwinNodeId } from '../../domain/twin'
import { PresetSelect } from '../shared/PresetSelect'
import { SCHEDULE_VIEWS, useScenarioParams } from '../shared/useScenarioParams'
import { isTwinNode, NODE_TITLES } from './cards'
import { NARROW, WIDE, WIDE_LAYOUT_QUERY } from './layout'
import { NodeDetails } from './NodeDetails'
import { TwinDataTable } from './TwinDataTable'
import { TwinLegend } from './TwinLegend'
import { TwinMap } from './TwinMap'
import { TwinStatusStrip } from './TwinStatusStrip'
import { TwinTimeline } from './TwinTimeline'
import { usePlayback } from './usePlayback'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'

/** Opens on the evening outage: solar, battery charging and an outage response in one day. */
const DEFAULT_PRESET: PresetId = 'evening_grid_failure'

function Twin({
  run,
  view,
  hour,
  setHour,
}: {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  setHour: (hour: number) => void
}) {
  const wide = useMediaQuery(WIDE_LAYOUT_QUERY)
  const reducedMotion = useReducedMotion()
  const [params, setParams] = useSearchParams()
  // ?node= lets another workspace open the twin on the part of the campus that was clicked.
  const requested = params.get('node')
  const node: TwinNodeId = isTwinNode(requested) ? requested : 'battery'
  const setNode = (id: TwinNodeId) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set('node', id)
        return next
      },
      { replace: true },
    )
  const playback = usePlayback(hour, setHour)
  const data = twinHour(run, view, hour)
  const maxKw = maxFlowKw(run)
  const tableId = useId()

  return (
    <>
      <TwinStatusStrip data={data} live={!playback.playing} />

      <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <section
          aria-label="Energy flow map"
          className="min-w-0 rounded-hero border border-line bg-surface-800/60 shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]"
        >
          <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-fg">Campus energy flows</h2>
              <p className="mt-1 max-w-prose text-sm text-fg-muted">
                Each hour of the {view} schedule from the optimizer. Select any part of the campus for its details.
              </p>
            </div>
            {!data.gridAvailable && (
              <StatusPill tone="critical">Grid outage this hour</StatusPill>
            )}
          </header>
          <div className="px-5 pb-1 pt-3">
            <TwinLegend maxKw={maxKw} />
          </div>
          <div className="mx-auto max-w-[1120px] px-2 pb-2 pt-1 sm:px-4">
            <TwinMap
              data={data}
              layout={wide ? WIDE : NARROW}
              maxKw={maxKw}
              animate={!reducedMotion}
              selected={node}
              onSelect={setNode}
            />
          </div>
          <div className="border-t border-line px-5 py-4">
            <TwinTimeline
              hour={hour}
              onHour={setHour}
              markers={dayMarkers(run, view)}
              playing={playback.playing}
              speed={playback.speed}
              onPlay={playback.play}
              onPause={playback.pause}
              onRestart={playback.restart}
              onSpeed={playback.setSpeed}
            />
          </div>
        </section>

        <Panel
          title={NODE_TITLES[node]}
          description="This hour in both schedules. The column in the darker cell is the schedule on the map."
          className="2xl:self-start"
        >
          <NodeDetails run={run} hour={hour} view={view} node={node} />
        </Panel>
      </div>

      <Panel title="Hourly data" description="Every value the twin draws, as a table. Select an hour to show it on the map.">
        <details className="group" id={tableId}>
          <summary className="cursor-pointer select-none text-sm font-medium text-cyan hover:underline">
            Show the {view} schedule as a table
          </summary>
          <div className="mt-3">
            <TwinDataTable run={run} view={view} hour={hour} onSelectHour={setHour} />
          </div>
        </details>
      </Panel>

      <Panel title="How to read the twin">
        <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-fg-muted">
          <li>
            Every number is an hourly value from the backend's {view === 'optimized' ? 'optimized' : 'baseline'} schedule (power in kW,
            which is also kWh over the hour). Playback only changes which hour is shown; nothing is interpolated.
          </li>
          <li>
            The campus bus is a balance point: supply (grid, solar, battery discharge) equals use (served load, EV charging, battery
            charging) every hour. The optimizer does not decide which source feeds which building, so the twin does not draw that.
          </li>
          <li>
            The optimizer is given the outage in advance (perfect foresight); the baseline only reacts when it happens.
          </li>
          <li>This is a simulation on synthetic data. GridWise is not connected to campus equipment and controls nothing.</li>
        </ul>
      </Panel>
    </>
  )
}

const COPILOT_OWNER = Symbol('digital-twin')

export function DigitalTwinPage() {
  const presets = usePresets()
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data, DEFAULT_PRESET)
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const nav = NAV_ITEMS.find((item) => item.path === '/twin')
  useRegisterCopilotContext(presetTarget('twin', presetId, run.data, view, hour), COPILOT_OWNER)

  return (
    <>
      <PageHeader
        title="Digital Twin"
        description={nav?.summary ?? ''}
        context={<StatusPill tone="neutral">Simulated scenarios, synthetic data</StatusPill>}
      />

      <div className="space-y-5">
        {presets.isPending ? (
          <div aria-busy aria-label="Loading scenarios">
            <Skeleton className="h-20 w-full rounded-panel" />
          </div>
        ) : presets.isError ? (
          <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
        ) : presets.data.length === 0 || !presetId ? (
          <EmptyState title="No scenarios available" description="The backend returned no presets." />
        ) : (
          <Panel>
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <PresetSelect presets={presets.data} value={presetId} onChange={selectPreset} className="min-w-0 flex-1" />
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl label="Schedule shown" options={SCHEDULE_VIEWS} value={view} onChange={setView} size="md" />
                <Link
                  to={`/resilience${search}`}
                  className="inline-flex items-center gap-1.5 rounded-control border border-line px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:border-line-strong hover:text-fg"
                >
                  <Activity aria-hidden size={14} />
                  Open in Resilience Center
                </Link>
              </div>
            </div>
          </Panel>
        )}

        {presetId &&
          (run.isPending ? (
            <div className="space-y-5" aria-busy aria-label="Loading the twin">
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-[420px] w-full rounded-hero" />
            </div>
          ) : run.isError ? (
            <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
          ) : (
            <Twin key={presetId} run={run.data} view={view} hour={hour} setHour={setHour} />
          ))}
      </div>
    </>
  )
}
