import { lazy, Suspense, useMemo, useState } from 'react'
import type { CampusScenario, OptimizationRunResponse } from '../../api/types'
import { ChartFrame, HourScrubber, SegmentedControl, Skeleton, type LegendItem } from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatInr, formatNumber, formatPower } from '../../domain/format'
import { buildDayRows, outageHours } from '../../domain/series'
import type { RibbonMode } from './DayRibbonChart'

const DayRibbonChart = lazy(() => import('./DayRibbonChart'))

const MODES = [
  { value: 'power', label: 'Load and solar' },
  { value: 'tariff', label: 'Tariff' },
  { value: 'carbon', label: 'Grid carbon' },
] as const satisfies ReadonlyArray<{ value: RibbonMode; label: string }>

interface DayRibbonProps {
  scenario: CampusScenario | undefined
  run: OptimizationRunResponse | undefined
  loading: boolean
  error: unknown
  onRetry: () => void
}

function legendFor(mode: RibbonMode, hasRun: boolean, hasOutage: boolean): LegendItem[] {
  const outage: LegendItem[] = hasOutage
    ? [{ label: 'Grid outage', color: ENERGY_COLORS.unservedCritical, shape: 'band' }]
    : []
  if (mode === 'tariff') return [{ label: 'Tariff, INR/kWh', color: CHART_COLORS.tariff, shape: 'area' }, ...outage]
  if (mode === 'carbon') return [{ label: 'Grid carbon intensity, kg CO₂e/kWh', color: CHART_COLORS.tariff, shape: 'line' }, ...outage]
  return [
    { label: 'Building demand', color: ENERGY_COLORS.critical, shape: 'line' },
    { label: 'Solar available', color: ENERGY_COLORS.solar, shape: 'area' },
    ...(hasRun
      ? ([
          { label: 'Grid import, optimized', color: ENERGY_COLORS.grid, shape: 'line' },
          { label: 'Grid import, baseline', color: CHART_COLORS.tariff, shape: 'line' },
        ] satisfies LegendItem[])
      : []),
    ...outage,
  ]
}

/** The hero: one simulated campus day, hour by hour, from the backend scenario (and run, once there is one). */
export function DayRibbon({ scenario, run, loading, error, onRetry }: DayRibbonProps) {
  const [mode, setMode] = useState<RibbonMode>('power')
  const [hour, setHour] = useState(12)
  const rows = useMemo(() => (scenario ? buildDayRows(scenario, run) : []), [scenario, run])
  const outages = useMemo(() => (scenario ? outageHours(scenario) : []), [scenario])
  const row = rows[hour]
  const unit = mode === 'power' ? 'kW' : mode === 'tariff' ? 'INR per kWh' : 'kg CO₂e per kWh'

  const readout: Array<[string, string]> = row
    ? [
        ['Building demand', formatPower(row.demandKw)],
        ['Solar available', formatPower(row.solarAvailableKw)],
        ['Tariff', `${formatInr(row.tariffInrPerKwh, 2)}/kWh`],
        ['Grid carbon', `${formatNumber(row.carbonKgPerKwh, 2)} kg/kWh`],
        ...(row.gridOptimizedKw !== null
          ? ([['Grid import, optimized', formatPower(row.gridOptimizedKw)]] as Array<[string, string]>)
          : []),
      ]
    : []

  return (
    <ChartFrame
      variant="hero"
      title="The campus day"
      description={
        run
          ? 'Inputs for the simulated day with the grid import of the latest run. Click the chart or use the scrubber to inspect an hour.'
          : 'Inputs for the simulated day, before any optimization. Click the chart or use the scrubber to inspect an hour.'
      }
      legend={legendFor(mode, Boolean(run), outages.length > 0)}
      actions={<SegmentedControl label="Chart view" options={MODES} value={mode} onChange={setMode} />}
      height={300}
      loading={loading}
      error={error}
      onRetry={onRetry}
      footer={
        scenario && !error ? (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <HourScrubber hour={hour} onChange={setHour} markedHours={outages} markedLabel="Grid outage" />
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3 lg:flex lg:gap-6">
              {readout.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-fg-subtle">{label}</dt>
                  <dd className="text-sm font-medium text-fg tabular">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        ) : null
      }
    >
      <div className="relative h-full">
        <span className="absolute -top-0.5 left-1 text-[11px] text-fg-subtle">{unit}</span>
        <Suspense fallback={<Skeleton className="h-full w-full" />}>
          <DayRibbonChart rows={rows} mode={mode} selectedHour={hour} onSelectHour={setHour} />
        </Suspense>
      </div>
    </ChartFrame>
  )
}
