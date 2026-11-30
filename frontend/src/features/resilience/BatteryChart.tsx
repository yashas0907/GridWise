import {
  Area,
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
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHour, formatHourRange, formatNumber, formatPower } from '../../domain/format'
import { batteryRows, outageFlags, spans, type BatteryRow, type ScheduleView } from '../../domain/resilience'
import { prefersReducedMotion } from '../../domain/series'

const axisTick = { fill: CHART_COLORS.axis, fontSize: 11 }

function BatteryTooltip({ row }: { row: BatteryRow | undefined }) {
  if (!row) return null
  const lines: Array<[string, string]> = [
    ['In the battery, end of hour', formatEnergy(row.socKwh)],
    ['Giving power to the campus', formatPower(row.dischargeKw)],
    ['Filling', formatPower(-row.chargeKw)],
    ['From the grid', row.gridAvailable ? formatPower(row.gridImportKw) : 'Blackout'],
  ]
  return (
    <div className="rounded-control border border-line-strong bg-surface-700 px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-fg tabular">{formatHourRange(row.hour)}</p>
      {lines.map(([label, value]) => (
        <p key={label} className="flex justify-between gap-4 text-fg-muted">
          <span>{label}</span>
          <span className="text-fg tabular">{value}</span>
        </p>
      ))}
    </div>
  )
}

interface BatteryChartProps {
  run: OptimizationRunResponse
  view: ScheduleView
  selectedHour: number
  onSelectHour: (hour: number) => void
}

/**
 * Stored energy (left axis, kWh) with battery power and grid import (right axis, kW).
 * Discharge points up, charging points down; dashed lines are the battery's SOC limits.
 */
export function BatteryChart({ run, view, selectedHour, onSelectHour }: BatteryChartProps) {
  const rows = batteryRows(run, view)
  const battery = run.scenario.battery
  const minSoc = battery.capacity_kwh * battery.min_soc_fraction
  const maxSoc = battery.capacity_kwh * battery.max_soc_fraction
  const outageSpans = spans(outageFlags(run.scenario))
  const animate = !prefersReducedMotion()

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
            yAxisId="kwh"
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
        <YAxis
          yAxisId="kwh"
          width={48}
          domain={[0, battery.capacity_kwh]}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => formatNumber(value, 0)}
        />
        <YAxis
          yAxisId="kw"
          orientation="right"
          width={44}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => formatNumber(value, 0)}
        />
        <Tooltip
          cursor={{ fill: 'var(--chart-hover-fill)' }}
          content={(props) => <BatteryTooltip row={props.payload?.[0]?.payload as BatteryRow | undefined} />}
        />
        <ReferenceLine yAxisId="kwh" y={maxSoc} stroke={ENERGY_COLORS.battery} strokeDasharray="4 4" strokeOpacity={0.5} />
        <ReferenceLine yAxisId="kwh" y={minSoc} stroke={ENERGY_COLORS.battery} strokeDasharray="4 4" strokeOpacity={0.5} />
        <ReferenceLine yAxisId="kw" y={0} stroke={CHART_COLORS.gridLine} />
        <Bar yAxisId="kw" stackId="battery" dataKey="dischargeKw" name="Discharging" fill={ENERGY_COLORS.battery} fillOpacity={0.75} isAnimationActive={animate} />
        <Bar yAxisId="kw" stackId="battery" dataKey="chargeKw" name="Charging" fill={ENERGY_COLORS.battery} fillOpacity={0.3} isAnimationActive={animate} />
        <Area
          yAxisId="kwh"
          type="monotone"
          dataKey="socKwh"
          name="Stored energy"
          stroke={ENERGY_COLORS.battery}
          strokeWidth={2}
          fill={ENERGY_COLORS.battery}
          fillOpacity={0.08}
          isAnimationActive={animate}
        />
        <Line
          yAxisId="kw"
          type="monotone"
          dataKey="gridImportKw"
          name="Grid import"
          stroke={ENERGY_COLORS.grid}
          strokeWidth={1.5}
          dot={false}
          isAnimationActive={animate}
        />
        <ReferenceLine yAxisId="kwh" x={selectedHour} stroke={CHART_COLORS.selection} strokeDasharray="3 3" strokeOpacity={0.8} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
