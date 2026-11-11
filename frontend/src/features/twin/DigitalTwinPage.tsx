import { Activity } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router'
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
import { ENERGY_COLORS } from '../../domain/energy'
import { formatPower } from '../../domain/format'
import { presetFacts, type ScheduleView } from '../../domain/resilience'
import { dayMarkers, maxFlowKw, twinHour, type TwinNodeId } from '../../domain/twin'
import { useScenarioParams } from '../shared/useScenarioParams'
import { NODE_TITLES } from './cards'
import { NARROW, WIDE, WIDE_LAYOUT_QUERY } from './layout'
import { NodeDetails } from './NodeDetails'
import { TwinDataTable } from './TwinDataTable'
import { TwinMap } from './TwinMap'
import { TwinStatusStrip } from './TwinStatusStrip'
import { TwinTimeline } from './TwinTimeline'
import { usePlayback } from './usePlayback'

/** Opens on the evening outage: solar, battery charging and an outage response in one day. */
const DEFAULT_PRESET: PresetId = 'evening_grid_failure'

const VIEWS = [
  { value: 'optimized', label: 'Optimized' },
  { value: 'baseline', label: 'Baseline' },
] as const satisfies ReadonlyArray<{ value: ScheduleView; label: string }>

const LEGEND = [
  { label: 'Grid', color: ENERGY_COLORS.grid },
  { label: 'Solar', color: ENERGY_COLORS.solar },
  { label: 'Battery', color: ENERGY_COLORS.battery },
  { label: 'EV charging', color: ENERGY_COLORS.ev },
  { label: 'Critical load', color: ENERGY_COLORS.critical },
  { label: 'Flexible load', color: ENERGY_COLORS.flexible },
  { label: 'Critical unserved', color: ENERGY_COLORS.unservedCritical, bar: true },
  { label: 'Flexible unserved', color: ENERGY_COLORS.unservedFlexible, bar: true },
]

function MapLegend({ maxKw }: { maxKw: number }) {
  return (
    <div className="space-y-2 px-5 pb-1 pt-3">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
        {LEGEND.map((item) => (
          <li key={item.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className={item.bar ? 'h-1.5 w-3.5 rounded-[2px]' : 'h-[3px] w-4 rounded-full'}
              style={{ backgroundColor: item.color }}
            />
            {item.label}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="6">
            <line x1="1" y1="3" x2="17" y2="3" stroke="rgba(148,163,184,0.5)" strokeWidth="1.5" strokeDasharray="3 4" />
          </svg>
          No flow
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="8">
            <line x1="1" y1="4" x2="6" y2="4" stroke="#f87171" strokeWidth="2" />
            <path d="M8,1 L12,7 M12,1 L8,7" stroke="#f87171" strokeWidth="1.6" />
            <line x1="14" y1="4" x2="18" y2="4" stroke="#f87171" strokeWidth="2" />
          </svg>
          Grid disconnected
        </li>
      </ul>
      <p className="text-[11px] text-fg-subtle">
        Line width is proportional to power; the widest line in this run is {formatPower(maxKw, 0)}. Arrows and moving dashes point the
        way energy flows. Bars on each card show served against unserved load, stored energy against its limits, and EV energy
        delivered so far.
      </p>
    </div>
  )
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
  const [node, setNode] = useState<TwinNodeId>('battery')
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
          <MapLegend maxKw={maxKw} />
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

export function DigitalTwinPage() {
  const presets = usePresets()
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data, DEFAULT_PRESET)
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const summary = presets.data?.find((preset) => preset.id === presetId)
  const nav = NAV_ITEMS.find((item) => item.path === '/twin')
  const selectId = useId()
  const facts = summary ? presetFacts(summary) : null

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
              <div className="min-w-0 flex-1">
                <label htmlFor={selectId} className="block text-xs font-medium text-fg-muted">
                  Scenario
                </label>
                <select
                  id={selectId}
                  value={presetId}
                  onChange={(event) => selectPreset(event.target.value as PresetId)}
                  className="mt-1.5 w-full max-w-md rounded-control border border-line bg-ink-950 px-3 py-2 text-sm text-fg"
                >
                  {presets.data.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                    </option>
                  ))}
                </select>
                {facts && (
                  <p className="mt-2 text-xs text-fg-subtle">
                    <span className={summary && summary.outage_hours.length > 0 ? 'text-danger' : undefined}>{facts.outage}</span>
                    {' · '}
                    <span className={facts.solar === 'Solar as forecast' ? undefined : 'text-warning'}>{facts.solar}</span>
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl label="Schedule shown" options={VIEWS} value={view} onChange={setView} size="md" />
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
