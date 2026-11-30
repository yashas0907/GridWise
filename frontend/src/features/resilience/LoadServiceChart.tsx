import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { OptimizationRunResponse } from '../../api/types'
import { cn } from '../../design'
import { CHART_COLORS, ENERGY_COLORS } from '../../domain/energy'
import { formatHour, formatHourRange, formatNumber, formatPower } from '../../domain/format'
import { loadServiceRows, outageFlags, spans, type LoadServiceRow, type ScheduleView } from '../../domain/resilience'
import { prefersReducedMotion } from '../../domain/series'
import { LOAD_SERIES } from './model'

const axisTick = { fill: CHART_COLORS.axis, fontSize: 11 }

function LoadTooltip({ row }: { row: LoadServiceRow | undefined }) {
  if (!row) return null
  const demand = row.criticalServed + row.criticalUnserved + row.flexibleServed + row.flexibleUnserved
  return (
    <div className="rounded-control border border-line-strong bg-surface-700 px-3 py-2 text-xs shadow-lg">
      <p className="mb-1 font-medium text-fg tabular">
        {formatHourRange(row.hour)}
        {!row.gridAvailable && <span className="ml-2 text-danger">Blackout</span>}
      </p>
      {LOAD_SERIES.map((series) => (
        <p key={series.key} className="flex items-center justify-between gap-4 text-fg-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: series.color }} />
            {series.label}
          </span>
          <span className="text-fg tabular">{formatPower(row[series.key])}</span>
        </p>
      ))}
      <p className="mt-1 flex justify-between gap-4 border-t border-line pt-1 text-fg-muted">
        <span>Building demand</span>
        <span className="text-fg tabular">{formatPower(demand)}</span>
      </p>
      {row.evCharge > 0.05 && (
        <p className="flex justify-between gap-4 text-fg-muted">
          <span>EV charging (not stacked)</span>
          <span className="text-fg tabular">{formatPower(row.evCharge)}</span>
        </p>
      )}
    </div>
  )
}

interface LoadServiceChartProps {
  run: OptimizationRunResponse
  view: ScheduleView
  selectedHour: number
  onSelectHour: (hour: number) => void
}

/** Building load per hour, split into served and unserved, critical and flexible (kW). */
export function LoadServiceChart({ run, view, selectedHour, onSelectHour }: LoadServiceChartProps) {
  const rows = loadServiceRows(run, view)
  const outageSpans = spans(outageFlags(run.scenario))
  const animate = !prefersReducedMotion()

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        data={rows}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
        barCategoryGap={2}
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
            ifOverflow="extendDomain"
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
          width={48}
          tick={axisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(value: number) => formatNumber(value, 0)}
        />
        <Tooltip
          cursor={{ fill: 'var(--chart-hover-fill)' }}
          content={(props) => <LoadTooltip row={props.payload?.[0]?.payload as LoadServiceRow | undefined} />}
        />
        {LOAD_SERIES.map((series) => (
          <Bar
            key={series.key}
            dataKey={series.key}
            name={series.label}
            stackId="load"
            fill={series.color}
            fillOpacity={series.opacity}
            isAnimationActive={animate}
            animationDuration={350}
          />
        ))}
        <ReferenceLine x={selectedHour} stroke={CHART_COLORS.selection} strokeDasharray="3 3" strokeOpacity={0.8} />
      </BarChart>
    </ResponsiveContainer>
  )
}

/**
 * Where each schedule loses critical load, hour by hour: one row per schedule, darker red =
 * more critical energy unserved. Makes the baseline/optimized difference visible at a glance.
 */
export function CriticalShortfallStrip({
  run,
  selectedHour,
  onSelectHour,
}: {
  run: OptimizationRunResponse
  selectedHour: number
  onSelectHour: (hour: number) => void
}) {
  const rowsFor = (view: ScheduleView) => loadServiceRows(run, view)
  const views: Array<[ScheduleView, string]> = [
    ['baseline', 'Without'],
    ['optimized', 'With'],
  ]
  const max = Math.max(
    ...views.flatMap(([view]) => rowsFor(view).map((row) => row.criticalUnserved)),
    0,
  )

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-fg-muted">Essential power lost, by hour (without / with GridWise)</p>
      {views.map(([view, label]) => (
        <div key={view} className="grid grid-cols-[72px_minmax(0,1fr)] items-center gap-2">
          <span className="text-xs text-fg-subtle">{label}</span>
          <ol className="grid grid-cols-24 gap-0.5" aria-label={`${label} GridWise: essential power lost by hour`}>
            {rowsFor(view).map((row) => {
              const share = max > 0 ? row.criticalUnserved / max : 0
              const text = `${formatHourRange(row.hour)}: ${formatPower(row.criticalUnserved)} essential power lost`
              return (
                <li key={row.hour}>
                  <button
                    type="button"
                    aria-label={`${label}, ${text}`}
                    title={text}
                    onClick={() => onSelectHour(row.hour)}
                    className={cn(
                      'block h-4 w-full rounded-[2px]',
                      row.hour === selectedHour && 'outline outline-1 outline-accent',
                      row.criticalUnserved > 0.05 ? '' : 'bg-surface-700',
                    )}
                    style={
                      row.criticalUnserved > 0.05
                        ? { backgroundColor: ENERGY_COLORS.unservedCritical, opacity: 0.25 + 0.75 * share }
                        : undefined
                    }
                  />
                </li>
              )
            })}
          </ol>
        </div>
      ))}
    </div>
  )
}

/**
 * The same numbers as the chart, for screen readers. sr-only sits on a wrapping div: a table
 * cannot shrink below its content width, so an sr-only <table> would widen the page on phones.
 */
export function LoadServiceTable({ run, view }: { run: OptimizationRunResponse; view: ScheduleView }) {
  const rows = loadServiceRows(run, view)
  return (
    <div className="sr-only">
    <table>
      <caption>Hourly load service, {view} schedule (kW)</caption>
      <thead>
        <tr>
          <th scope="col">Hour</th>
          <th scope="col">Grid</th>
          {LOAD_SERIES.map((series) => (
            <th key={series.key} scope="col">
              {series.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.hour}>
            <th scope="row">{formatHourRange(row.hour)}</th>
            <td>{row.gridAvailable ? 'available' : 'outage'}</td>
            {LOAD_SERIES.map((series) => (
              <td key={series.key}>{formatNumber(row[series.key], 1)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  )
}
