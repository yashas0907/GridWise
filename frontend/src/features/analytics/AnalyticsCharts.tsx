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
import { formatHour, formatHourRange, formatInr, formatNumber } from '../../domain/format'
import { outageFlags, spans, type ScheduleView } from '../../domain/resilience'
import { BatteryChart } from '../resilience/BatteryChart'
import { LoadServiceChart } from '../resilience/LoadServiceChart'
import { hourlyCostAndCarbon, peakHour, type HourlyMoneyRow } from './analyticsModel'

export type AnalyticsChartKind = 'hourlyCost' | 'hourlyCarbon' | 'loadService' | 'battery'

interface AnalyticsChartProps {
  kind: AnalyticsChartKind
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  onHour: (hour: number) => void
}

const axisTick = { fill: CHART_COLORS.axis, fontSize: 11 }
/** Baseline bars are hatched as well as grey, so the two schedules differ by more than colour. */
const HATCH_ID = 'analytics-baseline-hatch'

function Hatch() {
  return (
    <defs>
      <pattern id={HATCH_ID} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="6" height="6" fill={CHART_COLORS.tariff} fillOpacity={0.25} />
        <line x1="0" y1="0" x2="0" y2="6" stroke={CHART_COLORS.tariff} strokeWidth="2.5" />
      </pattern>
    </defs>
  )
}

function MoneyTooltip({ row, kind }: { row: HourlyMoneyRow | undefined; kind: 'hourlyCost' | 'hourlyCarbon' }) {
  if (!row) return null
  const lines: Array<[string, string]> =
    kind === 'hourlyCost'
      ? [
          ['Price', `${formatInr(row.tariffInrPerKwh, 2)}/kWh`],
          ['Energy cost without GridWise', formatInr(row.baselineCostInr, 0)],
          ['Energy cost with GridWise', formatInr(row.optimizedCostInr, 0)],
        ]
      : [
          ['Grid carbon per kWh', `${formatNumber(row.carbonKgPerKwh, 2)} kg/kWh`],
          ['Carbon without GridWise', `${formatNumber(row.baselineCarbonKg, 1)} kg`],
          ['Carbon with GridWise', `${formatNumber(row.optimizedCarbonKg, 1)} kg`],
        ]
  return (
    <div className="rounded-control border border-line-strong bg-surface-700 px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-fg tabular">
        {formatHourRange(row.hour)}
        {!row.gridAvailable && <span className="ml-2 text-danger">Blackout</span>}
      </p>
      {lines.map(([label, value]) => (
        <p key={label} className="flex justify-between gap-4 text-fg-muted">
          <span>{label}</span>
          <span className="text-fg tabular">{value}</span>
        </p>
      ))}
    </div>
  )
}

function MoneyChart({ kind, run, view, hour, onHour }: AnalyticsChartProps & { kind: 'hourlyCost' | 'hourlyCarbon' }) {
  const rows = useMemo(() => hourlyCostAndCarbon(run), [run])
  const outages = spans(outageFlags(run.scenario))
  const animate = !useReducedMotion()
  const peak = peakHour(run, view)
  const cost = kind === 'hourlyCost'
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={rows}
        margin={{ top: 16, right: 4, bottom: 0, left: 0 }}
        barCategoryGap={4}
        barGap={1}
        onClick={(state) => {
          const index = Number(state?.activeTooltipIndex)
          if (Number.isInteger(index) && index >= 0 && index < 24) onHour(index)
        }}
      >
        <Hatch />
        <CartesianGrid vertical={false} stroke={CHART_COLORS.gridLine} />
        {outages.map((span) => (
          <ReferenceArea key={span.start} yAxisId="left" x1={span.start} x2={span.end - 1} fill={ENERGY_COLORS.unservedCritical} fillOpacity={0.09} strokeOpacity={0} />
        ))}
        <XAxis dataKey="hour" interval={0} tickFormatter={(h: number) => (h % 3 === 0 ? formatHour(h) : '')} tick={axisTick} tickLine={false} axisLine={{ stroke: CHART_COLORS.gridLine }} />
        <YAxis yAxisId="left" width={52} tick={axisTick} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatNumber(v, 0)} />
        {!cost && (
          <YAxis yAxisId="right" orientation="right" width={40} tick={axisTick} tickLine={false} axisLine={false} domain={[0, 'auto']} tickFormatter={(v: number) => formatNumber(v, 2)} />
        )}
        <Tooltip cursor={{ fill: 'var(--chart-hover-fill)' }} content={(props) => <MoneyTooltip kind={kind} row={props.payload?.[0]?.payload as HourlyMoneyRow | undefined} />} />
        <Bar yAxisId="left" dataKey={cost ? 'baselineCostInr' : 'baselineCarbonKg'} name="Without GridWise" fill={`url(#${HATCH_ID})`} stroke={CHART_COLORS.tariff} strokeWidth={0.5} isAnimationActive={animate} />
        <Bar yAxisId="left" dataKey={cost ? 'optimizedCostInr' : 'optimizedCarbonKg'} name="With GridWise" fill={ENERGY_COLORS.grid} fillOpacity={0.85} isAnimationActive={animate} />
        {!cost && (
          <Line yAxisId="right" type="monotone" dataKey="carbonKgPerKwh" name="Grid carbon per kWh" stroke={ENERGY_COLORS.solar} strokeWidth={1.75} strokeDasharray="5 3" dot={false} isAnimationActive={animate} />
        )}
        {cost && (
          <ReferenceLine
            yAxisId="left"
            x={peak.hour}
            stroke={ENERGY_COLORS.unservedFlexible}
            strokeDasharray="4 3"
            label={{ value: `Peak (${view})`, position: 'top', fill: ENERGY_COLORS.unservedFlexible, fontSize: 11 }}
          />
        )}
        <ReferenceLine yAxisId="left" x={hour} stroke={CHART_COLORS.selection} strokeDasharray="3 3" strokeOpacity={0.8} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}

/** Every Analytics chart, loaded on demand so the chart library is not in the first bundle. */
export default function AnalyticsChart(props: AnalyticsChartProps) {
  if (props.kind === 'loadService') return <LoadServiceChart run={props.run} view={props.view} selectedHour={props.hour} onSelectHour={props.onHour} />
  if (props.kind === 'battery') return <BatteryChart run={props.run} view={props.view} selectedHour={props.hour} onSelectHour={props.onHour} />
  return <MoneyChart {...props} kind={props.kind} />
}
