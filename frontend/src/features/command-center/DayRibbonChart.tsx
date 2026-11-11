import {
  Area,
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
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatHour, formatHourRange, formatInr, formatNumber, formatPower } from '../../domain/format'
import { prefersReducedMotion, type HourRow } from '../../domain/series'

export type RibbonMode = 'power' | 'tariff' | 'carbon'

interface DayRibbonChartProps {
  rows: HourRow[]
  mode: RibbonMode
  selectedHour: number
  onSelectHour: (hour: number) => void
}

const TICKS = [0, 3, 6, 9, 12, 15, 18, 21, 24]
const axisTick = { fill: CHART_COLORS.axis, fontSize: 11 }

function TooltipBody({ row, mode }: { row: HourRow | undefined; mode: RibbonMode }) {
  if (!row) return null
  const lines: Array<[string, string, string]> =
    mode === 'power'
      ? [
          ['Building demand', formatPower(row.demandKw), ENERGY_COLORS.critical],
          ['Solar available', formatPower(row.solarAvailableKw), ENERGY_COLORS.solar],
          ...(row.gridOptimizedKw !== null
            ? ([['Grid import, optimized', formatPower(row.gridOptimizedKw), ENERGY_COLORS.grid]] as Array<[string, string, string]>)
            : []),
          ...(row.gridBaselineKw !== null
            ? ([['Grid import, baseline', formatPower(row.gridBaselineKw), CHART_COLORS.tariff]] as Array<[string, string, string]>)
            : []),
        ]
      : mode === 'tariff'
        ? [['Tariff', `${formatInr(row.tariffInrPerKwh, 2)}/kWh`, CHART_COLORS.tariff]]
        : [['Grid carbon intensity', `${formatNumber(row.carbonKgPerKwh, 2)} kg/kWh`, CHART_COLORS.tariff]]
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

/** The 24-hour view of the campus day. Lazy-loaded so the chart library stays out of the first bundle. */
export default function DayRibbonChart({ rows, mode, selectedHour, onSelectHour }: DayRibbonChartProps) {
  const animate = !prefersReducedMotion()
  const outages = rows.filter((row) => !row.gridAvailable)

  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart
        data={rows}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        onClick={(state) => {
          const index = Number(state?.activeTooltipIndex)
          if (Number.isInteger(index) && index >= 0 && index < 24) onSelectHour(index)
        }}
      >
        <CartesianGrid vertical={false} stroke={CHART_COLORS.gridLine} />
        <XAxis
          type="number"
          dataKey="x"
          domain={[0, 24]}
          ticks={TICKS}
          tickFormatter={(value: number) => formatHour(value)}
          tick={axisTick}
          tickLine={false}
          axisLine={{ stroke: CHART_COLORS.gridLine }}
        />
        <YAxis
          width={52}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) =>
            mode === 'power' ? formatNumber(value, 0) : mode === 'tariff' ? formatNumber(value, 1) : formatNumber(value, 2)
          }
          domain={mode === 'power' ? [0, 'auto'] : ['auto', 'auto']}
        />
        {outages.map((row) => (
          <ReferenceArea key={`outage-${row.hour}`} x1={row.hour} x2={row.hour + 1} fill={ENERGY_COLORS.unservedCritical} fillOpacity={0.08} strokeOpacity={0} />
        ))}
        <Tooltip
          cursor={{ stroke: CHART_COLORS.cursor, strokeWidth: 1 }}
          content={(props) => (
            <TooltipBody row={props.payload?.[0]?.payload as HourRow | undefined} mode={mode} />
          )}
        />
        {mode === 'power' && (
          <>
            <Area
              type="monotone"
              dataKey="solarAvailableKw"
              name="Solar available"
              stroke={ENERGY_COLORS.solar}
              strokeWidth={1.5}
              fill={ENERGY_COLORS.solar}
              fillOpacity={0.14}
              isAnimationActive={animate}
              animationDuration={500}
            />
            <Line
              type="monotone"
              dataKey="demandKw"
              name="Building demand"
              stroke={ENERGY_COLORS.critical}
              strokeWidth={1.75}
              dot={false}
              isAnimationActive={animate}
              animationDuration={500}
            />
            {rows[0]?.gridBaselineKw !== null && (
              <Line
                type="monotone"
                dataKey="gridBaselineKw"
                name="Grid import, baseline"
                stroke={CHART_COLORS.tariff}
                strokeDasharray="4 4"
                strokeWidth={1.25}
                dot={false}
                isAnimationActive={animate}
              />
            )}
            {rows[0]?.gridOptimizedKw !== null && (
              <Line
                type="monotone"
                dataKey="gridOptimizedKw"
                name="Grid import, optimized"
                stroke={ENERGY_COLORS.grid}
                strokeWidth={2}
                dot={false}
                isAnimationActive={animate}
              />
            )}
          </>
        )}
        {mode === 'tariff' && (
          <Area
            type="step"
            dataKey="tariffInrPerKwh"
            name="Tariff"
            stroke={CHART_COLORS.tariff}
            strokeWidth={1.5}
            fill={CHART_COLORS.tariff}
            fillOpacity={0.08}
            isAnimationActive={animate}
          />
        )}
        {mode === 'carbon' && (
          <Line
            type="monotone"
            dataKey="carbonKgPerKwh"
            name="Grid carbon intensity"
            stroke={CHART_COLORS.tariff}
            strokeWidth={1.75}
            dot={false}
            isAnimationActive={animate}
          />
        )}
        <ReferenceLine x={selectedHour + 0.5} stroke={CHART_COLORS.selection} strokeDasharray="3 3" strokeOpacity={0.7} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
