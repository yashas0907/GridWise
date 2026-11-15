import type { HourlySchedule, OptimizationRunResponse } from '../../../api/types'
import { ENERGY_COLORS } from '../../../domain/energy'
import { formatHour, formatHourRange, formatPower } from '../../../domain/format'

const METRICS: Array<{ label: string; color: string; values: (s: HourlySchedule) => number[] }> = [
  { label: 'Grid import', color: ENERGY_COLORS.grid, values: (s) => s.grid_import_kw },
  { label: 'Solar used', color: ENERGY_COLORS.solar, values: (s) => s.solar_used_kw },
  { label: 'Solar curtailed', color: ENERGY_COLORS.solar, values: (s) => s.solar_curtailed_kw },
  { label: 'Battery discharging', color: ENERGY_COLORS.battery, values: (s) => s.battery_discharge_kw },
  { label: 'Battery charging', color: ENERGY_COLORS.battery, values: (s) => s.battery_charge_kw },
  { label: 'EV charging', color: ENERGY_COLORS.ev, values: (s) => s.ev_charge_kw },
  { label: 'Critical not served', color: ENERGY_COLORS.unservedCritical, values: (s) => s.critical_unserved_kw },
  { label: 'Flexible not served', color: ENERGY_COLORS.unservedFlexible, values: (s) => s.flexible_unserved_kw },
]
const W = 960
const L = 190
const R = 10
const CW = (W - L - R) / 24
const ROW = 15
const PAIR_GAP = 9
const LABEL = 'var(--chart-label)'

/**
 * Every hourly power value of both schedules as a grid: one pair of rows per quantity
 * (baseline above optimized), brightness = kW against that quantity's largest hour in either
 * schedule. Quantities that are zero all day in both schedules are listed, not drawn.
 */
export function HourlyHeatmap({ run, hour, onHour }: { run: OptimizationRunResponse; hour: number; onHour: (hour: number) => void }) {
  const rows = METRICS.map((m) => {
    const b = m.values(run.baseline_schedule)
    const o = m.values(run.optimized_schedule)
    return { ...m, b, o, max: Math.max(...b, ...o) }
  })
  const drawn = rows.filter((r) => r.max > 0.05)
  const omitted = rows.filter((r) => r.max <= 0.05).map((r) => r.label)
  const pairH = 2 * ROW + 2 + PAIR_GAP
  const H = 10 + drawn.length * pairH + 22
  const x = (h: number) => L + h * CW

  return (
    <div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Hourly heatmap, scrolls sideways on small screens">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="block h-auto w-full min-w-[640px] select-none"
          role="img"
          aria-label={`Hourly heatmap of ${drawn.map((r) => r.label.toLowerCase()).join(', ')}, baseline and optimized. The values are in the hourly data table.`}
        >
          {drawn.map((r, i) => {
            const y = 10 + i * pairH
            return (
              <g key={r.label}>
                <text x={L - 70} y={y + ROW + 4} textAnchor="end" fontSize={11} fill="var(--color-fg)">
                  {r.label}
                </text>
                <text x={L - 8} y={y + 11} textAnchor="end" fontSize={9.5} fill={LABEL}>
                  baseline
                </text>
                <text x={L - 8} y={y + ROW + 13} textAnchor="end" fontSize={9.5} fill={LABEL}>
                  optimized
                </text>
                {[r.b, r.o].map((values, row) =>
                  values.map((v, h) => (
                    <rect key={`${row}-${h}`} x={x(h) + 0.75} y={y + row * (ROW + 2)} width={CW - 1.5} height={ROW} rx={1.5} fill={v > 0.05 ? r.color : 'var(--chart-empty)'} opacity={v > 0.05 ? 0.18 + 0.82 * (v / r.max) : 1}>
                      <title>{`${r.label}, ${row === 0 ? 'baseline' : 'optimized'}, ${formatHourRange(h)}: ${formatPower(v)}`}</title>
                    </rect>
                  )),
                )}
              </g>
            )
          })}
          {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((t) => (
            <text key={t} x={x(t)} y={H - 6} textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'} fontSize={10} fill={LABEL} className="tabular">
              {formatHour(t)}
            </text>
          ))}
          <rect x={0} y={4} width={CW} height={H - 26} fill="none" stroke="var(--color-fg)" strokeWidth={1.2} style={{ transform: `translateX(${x(hour)}px)` }} className="pointer-events-none transition-transform duration-300 ease-out" />
          {Array.from({ length: 24 }, (_, h) => (
            <rect key={h} x={x(h)} y={0} width={CW} height={H - 20} fill="transparent" className="cursor-pointer" onClick={() => onHour(h)} />
          ))}
        </svg>
      </div>
      <p className="mt-2 text-[11px] text-fg-subtle">
        Brightness is kW against that quantity’s largest hour in either schedule. Hover a cell for its value; select a column to choose the hour.
        {omitted.length > 0 && ` Zero all day in both schedules, so not drawn: ${omitted.join(', ').toLowerCase()}.`}
      </p>
    </div>
  )
}
