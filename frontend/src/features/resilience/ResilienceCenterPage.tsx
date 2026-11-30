import type { ReactNode } from 'react'
import { Waypoints } from 'lucide-react'
import { Link } from 'react-router'
import { presetRunRequest, usePresetRuns, usePresets, usePresetScenario, useRun } from '../../api/queries'
import type { OptimizationRunResponse } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import {
  ChartFrame,
  EmptyState,
  ErrorPanel,
  Panel,
  SegmentedControl,
  MoreDetails,
  Skeleton,
  type LegendItem,
} from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHourSpans } from '../../domain/format'
import { splitPresetName, type ScheduleView } from '../../domain/resilience'
import { AssumptionsPanel } from './AssumptionsPanel'
import { BatteryChart } from './BatteryChart'
import { ComparisonTable } from './ComparisonTable'
import { DisruptionTimeline } from './DisruptionTimeline'
import { HourInspector } from './HourInspector'
import { CriticalShortfallStrip, LoadServiceChart, LoadServiceTable } from './LoadServiceChart'
import { LOAD_SERIES } from './model'
import { OutageSequence } from './OutageSequence'
import { PresetSelector } from './PresetSelector'
import { PriorityProof } from './PriorityProof'
import { SCHEDULE_VIEWS, useScenarioParams } from '../shared/useScenarioParams'
import { ResilienceOverview } from './ResilienceOverview'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'


const OUTAGE_LEGEND: LegendItem = { label: 'Blackout', color: ENERGY_COLORS.unservedCritical, shape: 'band' }

function Results({
  run,
  view,
  hour,
  setView,
  setHour,
  intro,
}: {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  setView: (view: ScheduleView) => void
  setHour: (hour: number) => void
  /** The scenario summary, placed after the outage sequence so Play is in the first view. */
  intro?: ReactNode
}) {
  const hasOutage = run.scenario.grid.availability.some((available) => !available)
  const viewToggle = <SegmentedControl label="Schedule shown" options={SCHEDULE_VIEWS} value={view} onChange={setView} />
  const battery = run.scenario.battery
  const viewMetrics = run.resilience[view]

  return (
    <>
      <OutageSequence run={run} hour={hour} setHour={setHour} view={view} setView={setView} />

      <section aria-label="Blackout overview">
        <ResilienceOverview run={run} />
      </section>

      <MoreDetails title="More details" hint="Hour-by-hour charts, the battery, a full comparison, and why essential buildings come first.">
      {intro}

      <ChartFrame
        title="Who got power, hour by hour"
        description={`What the buildings needed each hour, split into what they got and what they lost, ${view === 'optimized' ? 'with' : 'without'} GridWise. Click a bar to look closer.`}
        legend={[
          ...LOAD_SERIES.map((series) => ({ label: series.label, color: series.color, shape: 'area' as const })),
          ...(hasOutage ? [OUTAGE_LEGEND] : []),
        ]}
        actions={viewToggle}
        height={300}
        footer={<CriticalShortfallStrip run={run} selectedHour={hour} onSelectHour={setHour} />}
      >
        <div className="relative h-full">
          <span className="absolute -top-0.5 left-1 text-[11px] text-fg-subtle">kW</span>
          <LoadServiceChart run={run} view={view} selectedHour={hour} onSelectHour={setHour} />
        </div>
        <LoadServiceTable run={run} view={view} />
      </ChartFrame>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <ChartFrame
          title="Battery and grid"
          description="How full the battery is, when it fills and gives power, and how much comes from the grid."
          legend={[
            { label: 'Energy in the battery, kWh (left)', color: ENERGY_COLORS.battery, shape: 'line' },
            { label: 'Giving / filling, kW (right)', color: ENERGY_COLORS.battery, shape: 'area' },
            { label: 'From the grid, kW (right)', color: ENERGY_COLORS.grid, shape: 'line' },
            { label: 'Battery’s safe range', color: CHART_COLORS.tariff, shape: 'line' },
            ...(hasOutage ? [OUTAGE_LEGEND] : []),
          ]}
          actions={viewToggle}
          height={280}
          footer={
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
              {[
                ['Start of day', formatEnergy(run.baseline_metrics.battery_initial_soc_kwh)],
                [`End of day, ${view === 'optimized' ? 'with' : 'without'} GridWise`, formatEnergy(viewMetrics.battery_final_soc_kwh)],
                ['Needed for tomorrow', formatEnergy(run.solver.terminal_soc_floor_kwh)],
                ['Given during blackouts', formatEnergy(viewMetrics.battery_energy_delivered_during_outages_kwh)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-fg-subtle">{label}</dt>
                  <dd className="text-sm font-medium text-fg tabular">{value}</dd>
                </div>
              ))}
              <div className="col-span-2 sm:col-span-4">
                <dt className="sr-only">Limits</dt>
                <dd className="text-fg-subtle">
                  Safe range: {formatEnergy(battery.capacity_kwh * battery.min_soc_fraction, 0)} to{' '}
                  {formatEnergy(battery.capacity_kwh * battery.max_soc_fraction, 0)} stored, giving at most {battery.max_discharge_kw} kW.
                  {viewMetrics.terminal_soc_shortfall_kwh > 0.05 &&
                    ` Ends ${formatEnergy(viewMetrics.terminal_soc_shortfall_kwh)} short of what tomorrow needs.`}
                </dd>
              </div>
            </dl>
          }
        >
          <BatteryChart run={run} view={view} selectedHour={hour} onSelectHour={setHour} />
        </ChartFrame>

        <Panel title="Look at one hour" description="The chosen hour, with and without GridWise.">
          <HourInspector run={run} hour={hour} onSelectHour={setHour} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel
          title="Without GridWise vs with GridWise"
          description="Without GridWise, the campus only reacts once the blackout hits. GridWise plans the whole day ahead."
        >
          <ComparisonTable run={run} />
        </Panel>
        <Panel
          title="Why essential buildings come first"
          description="The order GridWise plans in, with the best result it found at each step."
        >
          <PriorityProof run={run} />
        </Panel>
      </div>

      <Panel title="Good to know" description="What these results do and don’t show.">
        <AssumptionsPanel run={run} />
      </Panel>
      </MoreDetails>
    </>
  )
}

function ResultsSkeleton() {
  return (
    <div className="space-y-5" aria-busy aria-label="Loading results">
      <Skeleton className="h-16 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-80 w-full" />
    </div>
  )
}

const COPILOT_OWNER = Symbol('resilience-center')

export function ResilienceCenterPage() {
  const presets = usePresets()
  const { presetId, view, hour, search, selectPreset, setView, setHour } = useScenarioParams(presets.data)
  const outcomes = usePresetRuns(presets.data?.map((preset) => preset.id) ?? [])
  const scenario = usePresetScenario(presetId)
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const summary = presets.data?.find((preset) => preset.id === presetId)
  const nav = NAV_ITEMS.find((item) => item.path === '/resilience')
  useRegisterCopilotContext(presetTarget('resilience', presetId, run.data, view, hour), COPILOT_OWNER)

  const intro = summary && (
    <Panel variant="hero">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-center">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-fg">{splitPresetName(summary.name).title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted">{summary.description}</p>
          <p className="mt-2 text-xs text-fg-subtle">
            {summary.outage_hours.length > 0
              ? `Blackout ${formatHourSpans(summary.outage_hours)}.`
              : 'Grid on all day.'}{' '}
            {scenario.data
              ? `Battery ${formatEnergy(scenario.data.battery.capacity_kwh, 0)}, ${scenario.data.battery.max_discharge_kw} kW.`
              : ''}
          </p>
          <Link
            to={`/twin${search}`}
            className="touch-target mt-3 inline-flex items-center gap-1.5 rounded-control border border-line-strong px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
          >
            <Waypoints aria-hidden size={14} />
            See this hour in the Digital Twin
          </Link>
        </div>
        {scenario.data ? (
          <DisruptionTimeline scenario={scenario.data} />
        ) : scenario.isError ? (
          <ErrorPanel error={scenario.error} onRetry={() => void scenario.refetch()} />
        ) : (
          <Skeleton className="h-16 w-full" />
        )}
      </div>
    </Panel>
  )

  return (
    <>
      <PageHeader
        title="Resilience Center"
        description={nav?.summary ?? ''}
      />

      <div className="space-y-5">
        <section aria-label="Choose a scenario">
          {presets.isPending ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-busy aria-label="Loading scenarios">
              {[0, 1, 2, 3, 4].map((i) => (
                <Skeleton key={i} className="h-40 w-full rounded-panel" />
              ))}
            </div>
          ) : presets.isError ? (
            <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
          ) : presets.data.length === 0 || !presetId ? (
            <EmptyState title="No scenarios available" description="The server sent no scenarios." />
          ) : (
            <PresetSelector
              presets={presets.data}
              outcomes={outcomes.map((outcome) => ({ data: outcome.data, isError: outcome.isError }))}
              selected={presetId}
              onSelect={selectPreset}
            />
          )}
        </section>


        {presetId &&
          (run.isPending ? (
            <ResultsSkeleton />
          ) : run.isError ? (
            <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
          ) : (
            <Results run={run.data} view={view} hour={hour} setView={setView} setHour={setHour} intro={intro} />
          ))}
      </div>
    </>
  )
}
