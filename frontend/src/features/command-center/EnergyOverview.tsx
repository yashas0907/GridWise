import { lazy, Suspense, useState } from 'react'
import type { OptimizationRunResponse } from '../../api/types'
import { ChartFrame, SegmentedControl, Skeleton, type LegendItem } from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHourRange, formatInr, formatNumber, formatPower } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { twinHour } from '../../domain/twin'
import type { OverviewMode } from './EnergyOverviewChart'

const EnergyOverviewChart = lazy(() => import('./EnergyOverviewChart'))

const MODES = [
  { value: 'balance', label: 'Energy' },
  { value: 'battery', label: 'Battery' },
  { value: 'tariff', label: 'Price' },
  { value: 'carbon', label: 'Carbon' },
] as const satisfies ReadonlyArray<{ value: OverviewMode; label: string }>

const OUTAGE: LegendItem = { label: 'Blackout', color: ENERGY_COLORS.unservedCritical, shape: 'band' }

function legendFor(mode: OverviewMode, hasOutage: boolean): LegendItem[] {
  const outage = hasOutage ? [OUTAGE] : []
  switch (mode) {
    case 'balance':
      return [
        { label: 'From the grid', color: ENERGY_COLORS.grid, shape: 'area' },
        { label: 'Solar used', color: ENERGY_COLORS.solar, shape: 'area' },
        { label: 'Battery giving (above 0) / filling (below 0)', color: ENERGY_COLORS.battery, shape: 'area' },
        { label: 'Power the campus needs (buildings + cars)', color: ENERGY_COLORS.critical, shape: 'line' },
        ...outage,
      ]
    case 'battery':
      return [
        { label: 'Energy in the battery, kWh (left)', color: ENERGY_COLORS.battery, shape: 'line' },
        { label: 'Giving / filling, kW (right)', color: ENERGY_COLORS.battery, shape: 'area' },
        { label: 'From the grid, kW (right)', color: ENERGY_COLORS.grid, shape: 'line' },
        { label: 'Battery’s safe range', color: ENERGY_COLORS.battery, shape: 'line' },
        ...outage,
      ]
    case 'tariff':
      return [{ label: 'Electricity price, INR/kWh', color: CHART_COLORS.tariff, shape: 'area' }, ...outage]
    case 'carbon':
      return [{ label: 'Grid carbon per kWh, kg CO₂e', color: CHART_COLORS.tariff, shape: 'line' }, ...outage]
  }
}

const DESCRIPTION: Record<OverviewMode, string> = {
  balance:
    'Where the campus’s power came from each hour, and how much it needed.',
  battery: 'How full the battery is, when it fills and when it gives power.',
  tariff: 'What electricity costs in each hour. Cheaper at night, dearer in the evening.',
  carbon: 'How much carbon each kWh from the grid emits, hour by hour.',
}

interface EnergyOverviewProps {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  onHour: (hour: number) => void
}

/** The 24-hour energy performance of the selected schedule, with the selected hour marked. */
export function EnergyOverview({ run, view, hour, onHour }: EnergyOverviewProps) {
  const [mode, setMode] = useState<OverviewMode>('balance')
  const hasOutage = run.scenario.grid.availability.some((available) => !available)
  const t = twinHour(run, view, hour)
  const unit = mode === 'balance' ? 'kW' : mode === 'battery' ? 'kWh | kW' : mode === 'tariff' ? 'INR per kWh' : 'kg CO₂e per kWh'
  const batteryPower =
    t.battery.mode === 'charging'
      ? `filling ${formatPower(t.battery.chargeKw)}`
      : t.battery.mode === 'discharging'
        ? `giving ${formatPower(t.battery.dischargeKw)}`
        : t.battery.mode

  const readout: Array<[string, string]> = [
    ['From the grid', t.gridAvailable ? formatPower(t.grid.importKw) : 'Blackout'],
    ['Solar used', formatPower(t.solar.usedKw)],
    ['Battery', `${formatEnergy(t.battery.socEndKwh, 0)}, ${batteryPower}`],
    ['Campus needs', formatPower(t.totalDemandKw)],
    ['Price', t.grid.tariffInrPerKwh === null ? '—' : `${formatInr(t.grid.tariffInrPerKwh, 2)}/kWh`],
    ['Grid carbon', t.grid.carbonKgPerKwh === null ? '—' : `${formatNumber(t.grid.carbonKgPerKwh, 2)} kg/kWh`],
  ]

  return (
    <ChartFrame
      title="The whole day"
      description={`${DESCRIPTION[mode]} Shown ${view === 'optimized' ? 'with' : 'without'} GridWise. Click an hour to look closer.`}
      legend={legendFor(mode, hasOutage)}
      actions={<SegmentedControl label="Energy chart" options={MODES} value={mode} onChange={setMode} />}
      height={300}
      footer={
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3 xl:grid-cols-6" aria-label={`Selected hour, ${formatHourRange(hour)}`}>
          {readout.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-fg-subtle">{label}</dt>
              <dd className="text-sm font-medium text-fg tabular">{value}</dd>
            </div>
          ))}
        </dl>
      }
    >
      <div className="relative h-full" data-chart-mode={mode}>
        <span className="absolute -top-0.5 left-1 z-10 text-[11px] text-fg-subtle">{unit}</span>
        <Suspense fallback={<Skeleton className="h-full w-full" />}>
          <EnergyOverviewChart run={run} view={view} mode={mode} selectedHour={hour} onSelectHour={onHour} />
        </Suspense>
      </div>
    </ChartFrame>
  )
}
