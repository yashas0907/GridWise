import { useMemo } from 'react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { OptimizationRunResponse } from '../../api/types'
import { useReducedMotion } from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatHour, formatHourRange, formatNumber, formatPower } from '../../domain/format'
import { energyBalanceRows, type EnergyBalanceRow } from '../../domain/performance'
import { outageFlags, spans, type ScheduleView } from '../../domain/resilience'
import { buildDayRows } from '../../domain/series'
import { BatteryChart } from '../resilience/BatteryChart'
import { DayRibbonChart } from './DayRibbonChart'

export type OverviewMode = 'balance' | 'battery' | 'tariff' | 'carbon'

interface EnergyOverviewChartProps {
  run: OptimizationRunResponse
  view: ScheduleView
  mode: OverviewMode
  selectedHour: number
  onSelectHour: (hour: number) => void
}

const axisTick = { fill: CHART_COLORS.axis, fontSize: 11 }

function BalanceTooltip({ row }: { row: EnergyBalanceRow | undefined }) {
  if (!row) return null
  const lines: Array<[string, string, string]> = [
    ['Grid import', row.gridAvailable ? formatPower(row.gridKw) : 'Grid outage', ENERGY_COLORS.grid],
    ['Solar used', formatPower(row.solarKw), ENERGY_COLORS.solar],
    ['Battery discharging', formatPower(row.dischargeKw), ENERGY_COLORS.battery],
    ['Battery charging', formatPower(row.chargeKw === null ? null : -row.chargeKw), ENERGY_COLORS.battery],
    ['Campus demand', formatPower(row.demandKw), ENERGY_COLORS.critical],
    ...(row.unservedKw ? ([['Demand not served', formatPower(row.unservedKw), ENERGY_COLORS.unservedCritical]] as Array<[string, string, string]>) : []),
  ]
  return (
    <div className="rounded-control border border-line-strong bg-surface-700 px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-fg tabular">
        {formatHourRange(row.hour)}
        {!row.gridAvailable && <span className="ml-2 text-danger">Grid outage</span>}
      </p>
      {lines.map(([label, value, color]) => (
        <p key={label} className="flex items-center justify-between gap-4 text-fg-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: color }} />
            {label}
          </span>
          <span className="text-fg tabular">{value}</span>
        </p>
      ))}
    </div>
  )
}

/**
 * The campus energy balance for each hour: bars above zero are where the campus's energy came
 * from (grid, solar, battery), the bar below zero is energy put into the battery, and the line
 * is campus demand. It is an aggregate: it never shows which source supplied which building.
 */
function BalanceChart({ run, view, selectedHour, onSelectHour }: Omit<EnergyOverviewChartProps, 'mode'>) {
  const rows = useMemo(() => energyBalanceRows(run, view), [run, view])
  const outageSpans = spans(outageFlags(run.scenario))
  const animate = !useReducedMotion()

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={rows}
        margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
        barCategoryGap={3}
        stackOffset="sign"
        onClick={(state) => {
          const index = Number(state?.activeTooltipIndex)
          if (Number.isInteger(index) && index >= 0 && index < 24) onSelectHour(index)
        }}
      >
        <CartesianGrid vertical={false} stroke={CHART_COLORS.gridLine} />
        {outageSpans.map((span) => (
          <ReferenceArea
            key={`outage-${span.start}`}
            x1={span.start}
            x2={span.end - 1}
            fill={ENERGY_COLORS.unservedCritical}
            fillOpacity={0.09}
            strokeOpacity={0}
          />
        ))}
        <XAxis
          dataKey="hour"
          tickFormatter={(hour: number) => (hour % 3 === 0 ? formatHour(hour) : '')}
          interval={0}
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: CHART_COLORS.gridLine }}
        />
        <YAxis width={48} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(value: number) => formatNumber(value, 0)} />
        <Tooltip
          cursor={{ fill: 'var(--chart-hover-fill)' }}
          content={(props) => <BalanceTooltip row={props.payload?.[0]?.payload as EnergyBalanceRow | undefined} />}
        />
        <ReferenceLine y={0} stroke={CHART_COLORS.gridLine} />
        <Bar stackId="energy" dataKey="gridKw" name="Grid import" fill={ENERGY_COLORS.grid} fillOpacity={0.85} isAnimationActive={animate} />
        <Bar stackId="energy" dataKey="solarKw" name="Solar used" fill={ENERGY_COLORS.solar} fillOpacity={0.85} isAnimationActive={animate} />
        <Bar stackId="energy" dataKey="dischargeKw" name="Battery discharging" fill={ENERGY_COLORS.battery} fillOpacity={0.85} isAnimationActive={animate} />
        <Bar stackId="energy" dataKey="chargeKw" name="Battery charging" fill={ENERGY_COLORS.battery} fillOpacity={0.35} isAnimationActive={animate} />
        <Line
          type="monotone"
          dataKey="demandKw"
          name="Campus demand"
          stroke={ENERGY_COLORS.critical}
          strokeWidth={2}
          dot={false}
          isAnimationActive={animate}
        />
        <ReferenceLine x={selectedHour} stroke={CHART_COLORS.selection} strokeDasharray="3 3" strokeOpacity={0.85} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/**
 * Every chart on the Command Center's energy overview. Loaded on demand, so the chart library
 * is not part of the first bundle.
 */
export default function EnergyOverviewChart({ run, view, mode, selectedHour, onSelectHour }: EnergyOverviewChartProps) {
  const dayRows = useMemo(() => buildDayRows(run.scenario, run), [run])
  if (mode === 'battery') return <BatteryChart run={run} view={view} selectedHour={selectedHour} onSelectHour={onSelectHour} />
  if (mode === 'tariff' || mode === 'carbon') {
    return <DayRibbonChart rows={dayRows} mode={mode} selectedHour={selectedHour} onSelectHour={onSelectHour} />
  }
  return <BalanceChart run={run} view={view} selectedHour={selectedHour} onSelectHour={onSelectHour} />
}
