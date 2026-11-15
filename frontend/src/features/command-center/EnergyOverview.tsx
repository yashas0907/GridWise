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
  { value: 'tariff', label: 'Tariff' },
  { value: 'carbon', label: 'Carbon' },
] as const satisfies ReadonlyArray<{ value: OverviewMode; label: string }>

const OUTAGE: LegendItem = { label: 'Grid outage', color: ENERGY_COLORS.unservedCritical, shape: 'band' }

function legendFor(mode: OverviewMode, hasOutage: boolean): LegendItem[] {
  const outage = hasOutage ? [OUTAGE] : []
  switch (mode) {
    case 'balance':
      return [
        { label: 'Grid import', color: ENERGY_COLORS.grid, shape: 'area' },
        { label: 'Solar used', color: ENERGY_COLORS.solar, shape: 'area' },
        { label: 'Battery discharging (above 0) / charging (below 0)', color: ENERGY_COLORS.battery, shape: 'area' },
        { label: 'Campus demand (buildings + EV)', color: ENERGY_COLORS.critical, shape: 'line' },
        ...outage,
      ]
    case 'battery':
      return [
        { label: 'Stored energy, kWh (left)', color: ENERGY_COLORS.battery, shape: 'line' },
        { label: 'Discharging / charging, kW (right)', color: ENERGY_COLORS.battery, shape: 'area' },
        { label: 'Grid import, kW (right)', color: ENERGY_COLORS.grid, shape: 'line' },
        { label: 'SOC limits', color: ENERGY_COLORS.battery, shape: 'line' },
        ...outage,
      ]
    case 'tariff':
      return [{ label: 'Tariff, INR/kWh', color: CHART_COLORS.tariff, shape: 'area' }, ...outage]
    case 'carbon':
      return [{ label: 'Grid carbon intensity, kg CO₂e/kWh', color: CHART_COLORS.tariff, shape: 'line' }, ...outage]
  }
}

const DESCRIPTION: Record<OverviewMode, string> = {
  balance:
    'Where the campus’s energy came from each hour, and how much it needed. A campus-wide total: it does not show which source supplied which building.',
  battery: 'Stored energy against the battery’s limits, with charging, discharging and grid import.',
  tariff: 'The scenario’s electricity price for each hour.',
  carbon: 'The scenario’s grid carbon intensity for each hour.',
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
      ? `charging ${formatPower(t.battery.chargeKw)}`
      : t.battery.mode === 'discharging'
        ? `discharging ${formatPower(t.battery.dischargeKw)}`
        : t.battery.mode

  const readout: Array<[string, string]> = [
    ['Grid import', t.gridAvailable ? formatPower(t.grid.importKw) : 'Outage'],
    ['Solar used', formatPower(t.solar.usedKw)],
    ['Battery', `${formatEnergy(t.battery.socEndKwh, 0)}, ${batteryPower}`],
    ['Campus demand', formatPower(t.totalDemandKw)],
    ['Tariff', t.grid.tariffInrPerKwh === null ? '—' : `${formatInr(t.grid.tariffInrPerKwh, 2)}/kWh`],
    ['Grid carbon', t.grid.carbonKgPerKwh === null ? '—' : `${formatNumber(t.grid.carbonKgPerKwh, 2)} kg/kWh`],
  ]

  return (
    <ChartFrame
      title="Energy performance"
      description={`${DESCRIPTION[mode]} ${view === 'optimized' ? 'Optimized' : 'Baseline'} schedule. Select an hour to inspect it; the same hour is marked across this page.`}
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
