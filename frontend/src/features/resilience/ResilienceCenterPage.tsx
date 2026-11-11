import { useSearchParams } from 'react-router'
import { presetRunRequest, usePresetRuns, usePresets, usePresetScenario, useRun } from '../../api/queries'
import type { OptimizationRunResponse, PresetId, PresetSummary } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import {
  ChartFrame,
  EmptyState,
  ErrorPanel,
  Panel,
  SegmentedControl,
  Skeleton,
  StatusPill,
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
import { PresetSelector } from './PresetSelector'
import { PriorityProof } from './PriorityProof'
import { ResilienceOverview } from './ResilienceOverview'

/** Opens on the extended outage: the clearest demonstration of critical-load protection. */
export const DEFAULT_PRESET: PresetId = 'extended_grid_failure'

const VIEWS = [
  { value: 'optimized', label: 'Optimized' },
  { value: 'baseline', label: 'Baseline' },
] as const satisfies ReadonlyArray<{ value: ScheduleView; label: string }>

const OUTAGE_LEGEND: LegendItem = { label: 'Grid outage', color: ENERGY_COLORS.unservedCritical, shape: 'band' }

/** Reads ?preset, ?view and ?hour; anything invalid falls back instead of breaking the page. */
function useResilienceParams(presets: PresetSummary[] | undefined) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('preset')
  const known = presets?.map((preset) => preset.id) ?? []
  const presetId: PresetId | null =
    presets === undefined
      ? null
      : (known.find((id) => id === requested) ?? known.find((id) => id === DEFAULT_PRESET) ?? known[0] ?? null)
  const view: ScheduleView = params.get('view') === 'baseline' ? 'baseline' : 'optimized'
  const hourParam = Number(params.get('hour'))
  const summary = presets?.find((preset) => preset.id === presetId)
  const defaultHour = summary?.outage_hours[0] ?? 12
  const hour = params.has('hour') && Number.isInteger(hourParam) && hourParam >= 0 && hourParam <= 23 ? hourParam : defaultHour

  function update(changes: Record<string, string | null>, replace: boolean) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key)
          else next.set(key, value)
        }
        return next
      },
      { replace },
    )
  }

  return {
    presetId,
    view,
    hour,
    selectPreset: (id: PresetId) => update({ preset: id, hour: null }, false),
    setView: (value: ScheduleView) => update({ view: value }, true),
    setHour: (value: number) => update({ hour: String(value) }, true),
  }
}

function Results({
  run,
  view,
  hour,
  setView,
  setHour,
}: {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  setView: (view: ScheduleView) => void
  setHour: (hour: number) => void
}) {
  const hasOutage = run.scenario.grid.availability.some((available) => !available)
  const viewToggle = <SegmentedControl label="Schedule shown" options={VIEWS} value={view} onChange={setView} />
  const battery = run.scenario.battery
  const viewMetrics = run.resilience[view]

  return (
    <>
      <section aria-label="Resilience overview">
        <ResilienceOverview run={run} />
      </section>

      <ChartFrame
        title="Hourly load service"
        description={`Building demand each hour, split into what the ${view} schedule serves and what it cannot. Click a bar to inspect that hour.`}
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
          description="Stored energy against the battery's limits, with charging, discharging and grid import."
          legend={[
            { label: 'Stored energy, kWh (left)', color: ENERGY_COLORS.battery, shape: 'line' },
            { label: 'Discharging / charging, kW (right)', color: ENERGY_COLORS.battery, shape: 'area' },
            { label: 'Grid import, kW (right)', color: ENERGY_COLORS.grid, shape: 'line' },
            { label: 'SOC limits', color: CHART_COLORS.tariff, shape: 'line' },
            ...(hasOutage ? [OUTAGE_LEGEND] : []),
          ]}
          actions={viewToggle}
          height={280}
          footer={
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-4">
              {[
                ['Start of day', formatEnergy(run.baseline_metrics.battery_initial_soc_kwh)],
                [`End of day, ${view}`, formatEnergy(viewMetrics.battery_final_soc_kwh)],
                ['End-of-day requirement', formatEnergy(run.solver.terminal_soc_floor_kwh)],
                ['Delivered during outages', formatEnergy(viewMetrics.battery_energy_delivered_during_outages_kwh)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-fg-subtle">{label}</dt>
                  <dd className="text-sm font-medium text-fg tabular">{value}</dd>
                </div>
              ))}
              <div className="col-span-2 sm:col-span-4">
                <dt className="sr-only">Limits</dt>
                <dd className="text-fg-subtle">
                  Limits: {formatEnergy(battery.capacity_kwh * battery.min_soc_fraction, 0)} to{' '}
                  {formatEnergy(battery.capacity_kwh * battery.max_soc_fraction, 0)} stored, {battery.max_discharge_kw} kW
                  maximum discharge.
                  {viewMetrics.terminal_soc_shortfall_kwh > 0.05 &&
                    ` Ends ${formatEnergy(viewMetrics.terminal_soc_shortfall_kwh)} below the requirement.`}
                </dd>
              </div>
            </dl>
          }
        >
          <BatteryChart run={run} view={view} selectedHour={hour} onSelectHour={setHour} />
        </ChartFrame>

        <Panel title="Inspect an hour" description="Both schedules for the selected hour.">
          <HourInspector run={run} hour={hour} onSelectHour={setHour} />
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel
          title="Baseline against optimized"
          description="The rule-based baseline reacts to the outage as it happens; the optimizer plans the whole day."
        >
          <ComparisonTable run={run} />
        </Panel>
        <Panel
          title="Why critical load comes first"
          description="The priority order the solver applied, with the optimum it proved at each stage."
        >
          <PriorityProof run={run} />
        </Panel>
      </div>

      <Panel title="Assumptions and limits" description="What these results do and do not show.">
        <AssumptionsPanel run={run} />
      </Panel>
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

export function ResilienceCenterPage() {
  const presets = usePresets()
  const { presetId, view, hour, selectPreset, setView, setHour } = useResilienceParams(presets.data)
  const outcomes = usePresetRuns(presets.data?.map((preset) => preset.id) ?? [])
  const scenario = usePresetScenario(presetId)
  const run = useRun(presetId ? presetRunRequest(presetId) : null)
  const summary = presets.data?.find((preset) => preset.id === presetId)
  const nav = NAV_ITEMS.find((item) => item.path === '/resilience')

  return (
    <>
      <PageHeader
        title="Resilience Center"
        description={nav?.summary ?? ''}
        context={<StatusPill tone="neutral">Simulated scenarios, synthetic data</StatusPill>}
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
            <EmptyState title="No scenarios available" description="The backend returned no resilience presets." />
          ) : (
            <PresetSelector
              presets={presets.data}
              outcomes={outcomes.map((outcome) => ({ data: outcome.data, isError: outcome.isError }))}
              selected={presetId}
              onSelect={selectPreset}
            />
          )}
        </section>

        {summary && (
          <Panel variant="hero">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:items-center">
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-fg">{splitPresetName(summary.name).title}</h2>
                <p className="mt-1 text-sm leading-relaxed text-fg-muted">{summary.description}</p>
                <p className="mt-2 text-xs text-fg-subtle">
                  {summary.outage_hours.length > 0
                    ? `Grid down ${formatHourSpans(summary.outage_hours)}.`
                    : 'Grid available all day.'}{' '}
                  {scenario.data
                    ? `Battery ${formatEnergy(scenario.data.battery.capacity_kwh, 0)}, ${scenario.data.battery.max_discharge_kw} kW.`
                    : ''}
                </p>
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
        )}

        {presetId &&
          (run.isPending ? (
            <ResultsSkeleton />
          ) : run.isError ? (
            <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
          ) : (
            <Results run={run.data} view={view} hour={hour} setView={setView} setHour={setHour} />
          ))}
      </div>
    </>
  )
}
