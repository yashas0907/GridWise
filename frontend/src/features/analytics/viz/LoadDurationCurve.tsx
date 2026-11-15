import type { OptimizationRunResponse } from '../../../api/types'
import { ENERGY_COLORS } from '../../../domain/energy'
import { formatNumber, formatPower } from '../../../domain/format'
import { niceCeil } from '../../dispatch/dispatchModel'
import { durationCurve, hoursAbove } from './flows'

const W = 520
const H = 260
const L = 48
const R = 14
const T = 16
const B = 34
const LABEL = 'var(--chart-label)'

/**
 * Grid import of the day sorted from the largest hour down, for both schedules. A flatter,
 * lower curve means the same day was carried with a smaller peak. Built from 24 hourly values
 * of one simulated day, so it is a day profile, not a yearly duration curve.
 */
export function LoadDurationCurve({ run }: { run: OptimizationRunResponse }) {
  const base = durationCurve(run.baseline_schedule.grid_import_kw)
  const opt = durationCurve(run.optimized_schedule.grid_import_kw)
  const limit = run.scenario.grid.max_import_kw
  const max = niceCeil(Math.max(base[0], opt[0], 1))
  const x = (i: number) => L + (i / 24) * (W - L - R)
  const y = (kw: number) => T + (H - T - B) * (1 - kw / max)
  const step = (values: number[]) => values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(v)} L${x(i + 1)},${y(v)}`).join(' ')
  const near = { baseline: hoursAbove(run.baseline_schedule.grid_import_kw, 0.9), optimized: hoursAbove(run.optimized_schedule.grid_import_kw, 0.9) }

  return (
    <figure className="min-w-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-label={`Grid import duration curve. Largest hour: baseline ${formatPower(base[0])}, optimized ${formatPower(opt[0])}. Smallest hour: baseline ${formatPower(base[23])}, optimized ${formatPower(opt[23])}.`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={L} x2={W - R} y1={y(f * max)} y2={y(f * max)} stroke="var(--chart-rule)" />
            <text x={L - 6} y={y(f * max) + 3.5} textAnchor="end" fontSize={10} fill={LABEL} className="tabular">
              {formatNumber(f * max, 0)}
            </text>
          </g>
        ))}
        <text x={L - 6} y={T - 5} textAnchor="end" fontSize={10} fill={LABEL}>
          kW
        </text>
        {limit <= max && (
          <>
            <line x1={L} x2={W - R} y1={y(limit)} y2={y(limit)} stroke={ENERGY_COLORS.grid} strokeDasharray="2 4" />
            <text x={W - R - 2} y={y(limit) - 4} textAnchor="end" fontSize={10} fill={ENERGY_COLORS.grid}>
              Grid limit
            </text>
          </>
        )}
        <path d={`${step(opt)} L${x(24)},${y(0)} L${x(0)},${y(0)} Z`} fill="var(--color-emerald)" opacity={0.08} />
        <path d={step(base)} fill="none" stroke="var(--chart-baseline)" strokeWidth={1.6} strokeDasharray="5 3" />
        <path d={step(opt)} fill="none" stroke="var(--color-emerald)" strokeWidth={2.2} />
        {[1, 6, 12, 18, 24].map((t) => (
          <text key={t} x={x(t - 0.5)} y={H - B + 16} textAnchor="middle" fontSize={10} fill={LABEL} className="tabular">
            {t}
          </text>
        ))}
        <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize={10} fill={LABEL}>
          Hours of the day, ranked by grid import
        </text>
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-subtle">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-0.5 w-4 bg-volt" />
          Optimized · {near.optimized} h within 10% of its peak
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-0 w-4 border-t border-dashed border-[var(--chart-baseline)]" />
          Baseline · {near.baseline} h within 10% of its peak
        </span>
      </figcaption>
    </figure>
  )
}
