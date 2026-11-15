import { Activity } from 'lucide-react'
import { useId, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { presetRunRequest, usePresets, useRun } from '../../api/queries'
import type { OptimizationRunResponse } from '../../api/types'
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
import { formatHourRange } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { dayMarkers, maxFlowKw, twinHour, type TwinNodeId } from '../../domain/twin'
import { PresetSelect } from '../shared/PresetSelect'
import { SCHEDULE_VIEWS, useScenarioParams } from '../shared/useScenarioParams'
import { isTwinNode, NODE_TITLES } from './cards'
import { WIDE_LAYOUT_QUERY } from './layout'
import { NodeDetails } from './NodeDetails'
import { TwinDataTable } from './TwinDataTable'
import { TwinLegend } from './TwinLegend'
import { CampusRig } from '../campus/CampusRig'
import { webglAvailable } from '../campus3d/webgl'
import { Twin3DView } from '../campus3d/Twin3DView'
import { AssetPicker } from './AssetPicker'
import { TwinStatusStrip } from './TwinStatusStrip'
import { TwinTimeline } from './TwinTimeline'
import { usePlayback } from './usePlayback'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'



const CAMERA = [
  { value: 'site', label: 'Whole site' },
  { value: 'focus', label: 'Focus selected' },
] as const

const VIEWS = [
  { value: '3d', label: '3D campus' },
  { value: 'map', label: '2D map' },
] as const
type TwinView = (typeof VIEWS)[number]['value']
const VIEW_KEY = 'gridwise-twin-view'

/** 3D when the browser can draw it, unless the visitor chose the map before. */
function initialView(): TwinView {
  if (!webglAvailable()) return 'map'
  try {
    return localStorage.getItem(VIEW_KEY) === 'map' ? 'map' : '3d'
  } catch {
    return '3d'
  }
}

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
  const [camera, setCamera] = useState<'site' | 'focus'>('site')
  const [canDraw3d] = useState(webglAvailable)
  const [mode, setModeState] = useState<TwinView>(initialView)
  const setMode = (next: TwinView) => {
    setModeState(next)
    try {
      localStorage.setItem(VIEW_KEY, next)
    } catch {
      // Storage can be blocked; the choice still applies for this visit.
    }
  }
  const map = (
    <CampusRig
      data={data}
      maxKw={maxKw}
      animate={!reducedMotion}
      layout={wide ? 'wide' : 'narrow'}
      selected={node}
      focus={camera === 'focus'}
      onSelect={setNode}
      className="block h-auto w-full select-none"
    />
  )

  return (
    <>
      <section
        aria-label="Energy flow map"
        className="min-w-0 overflow-hidden viewport rounded-hero border border-line bg-night"
      >
        <div className="grid grid-cols-1 2xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="relative min-w-0">
            <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-fg">Campus energy flows</h2>
                <p className="mt-1 max-w-md text-sm text-fg-muted">
                  The {view} schedule, hour by hour, simulated. Select any equipment to inspect it; the timeline under the campus changes the hour.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!data.gridAvailable && <StatusPill tone="critical">Grid outage this hour</StatusPill>}
                {canDraw3d && <SegmentedControl label="View" options={VIEWS} value={mode} onChange={setMode} />}
                {mode === 'map' && <SegmentedControl label="Camera" options={CAMERA} value={camera} onChange={setCamera} />}
              </div>
            </header>
            <div className="mt-3">
              {mode === '3d' ? (
                <Twin3DView data={data} maxKw={maxKw} animate={!reducedMotion} selected={node} onSelect={setNode} fallback={map} />
              ) : (
                map
              )}
            </div>
            {/* The hour control sits directly under the campus it changes. */}
            <div className="border-y border-line bg-surface-900/50 px-5 py-4">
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
              <p className="mt-2 text-xs text-fg-subtle">
                The selected hour is shared: the Command Center, Resilience Center and Copilot open on the same hour of the same scenario.
              </p>
            </div>
            <div className="px-5 py-4">
              <TwinLegend maxKw={maxKw} mode={mode} />
            </div>
          </div>
          <aside aria-label="Equipment inspector" className="grid min-w-0 grid-cols-1 gap-x-8 border-t border-line bg-surface-900/70 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] 2xl:block 2xl:border-l 2xl:border-t-0">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-fg-subtle">Inspector, {formatHourRange(hour)}</p>
              <h2 className="mt-1.5 text-lg font-semibold text-fg">{NODE_TITLES[node]}</h2>
              <p className="mt-1 text-xs text-fg-subtle">This hour in both schedules; the highlighted column is the schedule on the map.</p>
              <div className="mt-4">
                <NodeDetails run={run} hour={hour} view={view} node={node} />
              </div>
            </div>
            <AssetPicker data={data} selected={node} onSelect={setNode} />
          </aside>
        </div>
      </section>

      <TwinStatusStrip data={data} live={!playback.playing} />

      <Panel title="Hourly data" description="Every value the twin draws, as a table. Select an hour to show it on the map.">
        <details className="group" id={tableId}>
          <summary className="cursor-pointer select-none text-sm font-medium text-accent hover:underline">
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
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data)
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const nav = NAV_ITEMS.find((item) => item.path === '/twin')
  useRegisterCopilotContext(presetTarget('twin', presetId, run.data, view, hour), COPILOT_OWNER)

  return (
    <>
      <PageHeader
        title="Digital Twin"
        description={nav?.summary ?? ''}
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
                  className="touch-target inline-flex items-center gap-1.5 rounded-control border border-line-strong px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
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
