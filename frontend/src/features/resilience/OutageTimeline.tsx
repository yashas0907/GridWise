import { usePaint } from '../campus/campusTheme'
import type { OptimizationRunResponse } from '../../api/types'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHour, formatHourSpans } from '../../domain/format'

const W = 960
const L = 128
const R = 12
const CW = (W - L - R) / 24
const SOC = { y: 40, h: 92 }
const ROWS = [
  { key: 'critical', view: 'baseline', label: 'Critical · baseline', y: 148 },
  { key: 'critical', view: 'optimized', label: 'Critical · optimized', y: 166 },
  { key: 'flexible', view: 'baseline', label: 'Flexible · baseline', y: 192 },
  { key: 'flexible', view: 'optimized', label: 'Flexible · optimized', y: 210 },
] as const
const ROW_H = 14
const H = 250
const VOLT = '#b2d86b'
const BASE = '#a99c94'
const LABEL = '#8e8191'

const x = (hour: number) => L + hour * CW

/**
 * The outage day on one technical strip: grid state, stored energy for both schedules, and how
 * much of each load group each schedule serves every hour (cell fill = share served, the rest is
 * the shortfall). Everything is read from the run's hourly arrays.
 */
export function OutageTimeline({ run, hour, onHour }: { run: OptimizationRunResponse; hour: number; onHour: (hour: number) => void }) {
  const paint = usePaint()
  const { battery, grid } = run.scenario
  const cap = battery.capacity_kwh
  const socY = (kwh: number) => SOC.y + SOC.h - (SOC.h * kwh) / cap
  const line = (soc: number[], start: number) =>
    [`M${x(0)},${socY(start)}`, ...soc.map((kwh, h) => `L${x(h + 1)},${socY(kwh)}`)].join(' ')
  const opt = run.optimized_schedule.battery_soc_kwh
  const base = run.baseline_schedule.battery_soc_kwh
  const start = { optimized: run.optimized_metrics.battery_initial_soc_kwh, baseline: run.baseline_metrics.battery_initial_soc_kwh }
  const optLine = line(opt, start.optimized)
  const outageHours = grid.availability.flatMap((available, h) => (available ? [] : [h]))
  const minSoc = cap * battery.min_soc_fraction
  const maxSoc = cap * battery.max_soc_fraction

  const summary =
    `Outage timeline. Grid down ${formatHourSpans(outageHours)}. ` +
    `Stored energy at the end of the day: optimized ${formatEnergy(opt[23])}, baseline ${formatEnergy(base[23])}. ` +
    `The hour-by-hour values are in the tables on this page.`

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" role="img" aria-label={summary}>
      {/* Outage bands run the full height, so every row reads against them. */}
      {outageHours.map((h) => (
        <rect key={h} x={x(h)} y={6} width={CW} height={H - 34} fill={paint('#ff5468')} opacity={0.07} />
      ))}

      {/* Grid row */}
      <text x={L - 10} y={22} textAnchor="end" fontSize={11} fill={paint(LABEL)}>
        Grid
      </text>
      {grid.availability.map((available, h) => (
        <rect key={h} x={x(h) + 1} y={12} width={CW - 2} height={14} rx={1.5} fill={available ? paint('#321f32') : paint('#ff5468')} opacity={available ? 1 : 0.9} />
      ))}

      {/* Stored energy */}
      <text x={L - 10} y={(socY(maxSoc) + socY(minSoc)) / 2 + 4} textAnchor="end" fontSize={11} fill={paint(LABEL)}>
        Battery stored
      </text>
      <text x={L - 10} y={socY(maxSoc) + 4} textAnchor="end" fontSize={10} fill={paint(LABEL)} className="tabular">
        {Math.round(maxSoc)} kWh
      </text>
      <text x={L - 10} y={socY(minSoc) + 4} textAnchor="end" fontSize={10} fill={paint(LABEL)} className="tabular">
        {Math.round(minSoc)} kWh
      </text>
      <rect x={L} y={SOC.y} width={W - L - R} height={SOC.h} fill="none" stroke={paint('#321f32')} />
      {[maxSoc, minSoc].map((v) => (
        <line key={v} x1={L} x2={W - R} y1={socY(v)} y2={socY(v)} stroke={paint(LABEL)} strokeDasharray="3 4" strokeWidth={0.8} opacity={0.7} />
      ))}
      <path d={`${optLine} L${x(24)},${socY(0)} L${x(0)},${socY(0)} Z`} fill={paint(VOLT)} opacity={0.07} />
      <path d={line(base, start.baseline)} fill="none" stroke={paint(BASE)} strokeWidth={1.6} strokeDasharray="5 4" />
      <path d={optLine} fill="none" stroke={paint(VOLT)} strokeWidth={2.2} strokeLinejoin="round" />
      <circle cx={x(hour + 1)} cy={socY(base[hour])} r={3.5} fill={paint('#0e0a10')} stroke={paint(BASE)} strokeWidth={1.6} />
      <circle cx={x(hour + 1)} cy={socY(opt[hour])} r={4} fill={paint(VOLT)} />

      {/* Load service: fill = share served, remainder = shortfall */}
      {ROWS.map((row) => {
        const s = row.view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
        const served = row.key === 'critical' ? s.critical_served_kw : s.flexible_served_kw
        const unserved = row.key === 'critical' ? s.critical_unserved_kw : s.flexible_unserved_kw
        const servedColor = row.key === 'critical' ? paint(ENERGY_COLORS.critical) : paint(ENERGY_COLORS.flexible)
        const shortColor = row.key === 'critical' ? paint(ENERGY_COLORS.unservedCritical) : paint(ENERGY_COLORS.unservedFlexible)
        return (
          <g key={row.label}>
            <text x={L - 10} y={row.y + 11} textAnchor="end" fontSize={11} fill={paint(LABEL)}>
              {row.label}
            </text>
            {served.map((kw, h) => {
              const demand = kw + unserved[h]
              const share = demand > 0.05 ? kw / demand : null
              const cx = x(h) + 1
              const w = CW - 2
              return (
                <g key={h}>
                  <rect x={cx} y={row.y} width={w} height={ROW_H} rx={1.5} fill={paint('#261625')} />
                  {share !== null && (
                    <>
                      <rect x={cx} y={row.y} width={w} height={ROW_H} rx={1.5} fill={shortColor} opacity={share < 0.999 ? 0.9 : 0} />
                      <rect x={cx} y={row.y + ROW_H * (1 - share)} width={w} height={ROW_H * share} rx={1.5} fill={servedColor} opacity={row.view === 'optimized' ? 0.8 : 0.5} />
                    </>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}

      {/* Hour ticks */}
      {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((t) => (
        <text key={t} x={x(t)} y={H - 10} textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'} fontSize={10} fill={paint(LABEL)} className="tabular">
          {formatHour(t)}
        </text>
      ))}

      {/* Selected hour */}
      <rect
        x={0}
        y={6}
        width={CW}
        height={H - 34}
        fill="rgb(87 189 178 / 0.07)"
        stroke={paint('#57bdb2')}
        strokeWidth={1.2}
        style={{ transform: `translateX(${x(hour)}px)` }}
        className="pointer-events-none transition-transform duration-300 ease-out"
      />

      {/* Pointer targets: one column per hour. Keyboard users step with the buttons beside the strip. */}
      {Array.from({ length: 24 }, (_, h) => (
        <rect key={h} x={x(h)} y={6} width={CW} height={H - 34} fill="transparent" className="cursor-pointer" onClick={() => onHour(h)} />
      ))}
    </svg>
  )
}
