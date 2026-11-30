import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { OptimizationRunResponse } from '../../api/types'
import { cn } from '../../design'
import { ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHour, formatHourRange, formatInr, formatPower } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { dispatchScaleKw, scheduleOf, stack, SUPPLY, USE, type Layer } from './dispatchModel'

const W = 1000
const L = 66
const R = 14
const CW = (W - L - R) / 24
const BAL = { top: 22, half: 118 }
const ZERO = BAL.top + BAL.half
const BAT = { top: 286, h: 62 }
const EV = { top: 372, h: 24 }
const TAR = { top: 414, h: 14 }
const H = 462
const LABEL = 'var(--chart-label)'
const RULE = 'var(--chart-rule)'
const x = (h: number) => L + h * CW

function Swatch({ layer }: { layer: Layer }) {
  return (
    <span
      aria-hidden
      className="inline-block h-2.5 w-3 rounded-[2px]"
      style={
        layer.hatch
          ? { background: `repeating-linear-gradient(45deg, ${layer.color} 0 2px, transparent 2px 4px)`, outline: `1px solid ${layer.color}` }
          : { background: layer.color }
      }
    />
  )
}

interface DispatchBoardProps {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  onHour: (hour: number) => void
  title?: string
  description?: ReactNode
  actions?: ReactNode
}

/**
 * The 24-hour dispatch as one engineered drawing. Above the axis: what supplied the campus each
 * hour (grid, solar, battery) with curtailed solar hatched on top. Below: what used it (loads,
 * EV, battery charging) with unserved demand hatched. The halves mirror because the backend's
 * energy balance holds every hour. Lanes underneath show stored energy, the EV window and the
 * tariff. Every mark is a value from the run.
 */
export function DispatchBoard({ run, view, hour, onHour, title = 'Dispatch board', description, actions }: DispatchBoardProps) {
  const uid = useId().replace(/:/g, '')
  const [hover, setHover] = useState<number | null>(null)
  const s = scheduleOf(run, view)
  const other = scheduleOf(run, view === 'optimized' ? 'baseline' : 'optimized')
  const max = dispatchScaleKw(run)
  const k = BAL.half / max
  const { battery, ev, grid, tariff_inr_per_kwh: tariff } = run.scenario
  const cap = battery.capacity_kwh
  const socY = (kwh: number) => BAT.top + BAT.h - (BAT.h * kwh) / cap
  const initial = (view === 'optimized' ? run.optimized_metrics : run.baseline_metrics).battery_initial_soc_kwh
  const socPath = [`M${x(0)},${socY(initial)}`, ...s.battery_soc_kwh.map((v, h) => `L${x(h + 1)},${socY(v)}`)].join(' ')
  const tMin = Math.min(...tariff)
  const tMax = Math.max(...tariff)
  const tariffShade = (v: number) => (tMax - tMin < 1e-6 ? 0.35 : 0.15 + 0.75 * ((v - tMin) / (tMax - tMin)))
  const otherGrid = ['M', ...other.grid_import_kw.flatMap((v, h) => [`${x(h)},${ZERO - v * k}`, `${x(h + 1)},${ZERO - v * k}`])].join(' ').replace('M ', 'M')
  const shown = hover ?? hour
  const otherLabel = view === 'optimized' ? 'Without GridWise:' : 'With GridWise:'
  const pattern = (layer: Layer) => `${uid}-hatch-${layer.key}`

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const next =
      event.key === 'ArrowRight' || event.key === 'ArrowUp' ? hour + 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? hour - 1
      : event.key === 'Home' ? 0
      : event.key === 'End' ? 23
      : null
    if (next === null) return
    event.preventDefault()
    onHour(Math.min(23, Math.max(0, next)))
  }

  const rows: Array<{ label: string; layer?: Layer; get: (sch: typeof s) => string }> = [
    ...SUPPLY.map((layer) => ({ label: layer.label, layer, get: (sch: typeof s) => formatPower(layer.values(sch)[shown]) })),
    ...USE.map((layer) => ({ label: layer.label, layer, get: (sch: typeof s) => formatPower(layer.values(sch)[shown]) })),
    { label: 'In the battery, end of hour', get: (sch: typeof s) => formatEnergy(sch.battery_soc_kwh[shown], 0) },
  ]

  return (
    <section aria-label={title} className="@container min-w-0 overflow-hidden rounded-hero border border-line bg-surface-900">
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">
            {description ?? `Every hour, ${view === 'optimized' ? 'with' : 'without'} GridWise: where power came from above the line, what used it below. Hover or click an hour.`}
          </p>
        </div>
        {actions}
      </header>

      <div className="grid grid-cols-1 @[1000px]:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 px-2 pb-3 pt-2 sm:px-4">
          <div className="overflow-x-auto" tabIndex={-1}>
            <div
              role="slider"
              tabIndex={0}
              aria-label="Hour on the dispatch board"
              aria-valuemin={0}
              aria-valuemax={23}
              aria-valuenow={hour}
              aria-valuetext={formatHourRange(hour)}
              onKeyDown={onKey}
              onMouseLeave={() => setHover(null)}
              className="min-w-[640px] rounded-control outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" aria-hidden>
                <defs>
                  {[...SUPPLY, ...USE].filter((l) => l.hatch).map((layer) => (
                    <pattern key={layer.key} id={pattern(layer)} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                      <line x1="0" y1="0" x2="0" y2="5" stroke={layer.color} strokeWidth="1.6" />
                    </pattern>
                  ))}
                </defs>

                {/* Outage columns */}
                {grid.availability.map((available, h) =>
                  available ? null : <rect key={h} x={x(h)} y={BAL.top - 8} width={CW} height={TAR.top + TAR.h - BAL.top + 12} fill="var(--color-energy-unserved-critical)" opacity={0.08} />,
                )}

                {/* Balance axis */}
                {[-1, -0.5, 0, 0.5, 1].map((f) => (
                  <g key={f}>
                    <line x1={L} x2={W - R} y1={ZERO - f * BAL.half} y2={ZERO - f * BAL.half} stroke={f === 0 ? 'var(--chart-axis)' : RULE} strokeWidth={f === 0 ? 1.2 : 0.8} />
                    <text x={L - 8} y={ZERO - f * BAL.half + 3.5} textAnchor="end" fontSize={10} fill={LABEL} className="tabular">
                      {Math.round(Math.abs(f) * max)}
                    </text>
                  </g>
                ))}
                <text x={L - 8} y={BAL.top - 8} textAnchor="end" fontSize={10} fill={LABEL}>
                  kW
                </text>
                <text x={L + 6} y={BAL.top + 11} fontSize={10} fill={LABEL} >
                  Power in
                </text>
                <text x={L + 6} y={ZERO + BAL.half - 5} fontSize={10} fill={LABEL} >
                  Power used
                </text>

                {/* Bars */}
                {Array.from({ length: 24 }, (_, h) => (
                  <g key={h}>
                    {stack(SUPPLY, s, h).map(({ layer, from, to }) => (
                      <rect
                        key={layer.key}
                        className="dispatch-bar"
                        x={x(h) + 3}
                        width={CW - 6}
                        style={{ y: ZERO - to * k, height: Math.max(0, (to - from) * k) }}
                        fill={layer.hatch ? `url(#${pattern(layer)})` : layer.color}
                        opacity={layer.hatch ? 0.9 : 0.88}
                      />
                    ))}
                    {stack(USE, s, h).map(({ layer, from, to }) => (
                      <rect
                        key={layer.key}
                        className="dispatch-bar"
                        x={x(h) + 3}
                        width={CW - 6}
                        style={{ y: ZERO + from * k, height: Math.max(0, (to - from) * k) }}
                        fill={layer.hatch ? `url(#${pattern(layer)})` : layer.color}
                        opacity={layer.hatch ? 0.95 : layer.key === 'critical' ? 0.72 : 0.6}
                      />
                    ))}
                  </g>
                ))}

                {/* Grid limit and the other schedule's grid import */}
                <line x1={L} x2={W - R} y1={ZERO - grid.max_import_kw * k} y2={ZERO - grid.max_import_kw * k} stroke={ENERGY_COLORS.grid} strokeDasharray="2 4" strokeWidth={1} opacity={0.8} />
                <text x={W - R - 4} y={ZERO - grid.max_import_kw * k - 4} textAnchor="end" fontSize={10} fill={ENERGY_COLORS.grid}>
                  Grid limit {Math.round(grid.max_import_kw)} kW
                </text>
                <path d={otherGrid} fill="none" stroke="var(--color-fg)" strokeWidth={1.4} strokeDasharray="5 3" opacity={0.75} />

                {/* Battery lane */}
                <text x={L - 8} y={BAT.top + BAT.h / 2 + 4} textAnchor="end" fontSize={11} fill={LABEL}>
                  Battery
                </text>
                <rect x={L} y={BAT.top} width={W - L - R} height={BAT.h} fill="none" stroke={RULE} />
                {[battery.min_soc_fraction, battery.max_soc_fraction].map((f) => (
                  <line key={f} x1={L} x2={W - R} y1={socY(cap * f)} y2={socY(cap * f)} stroke={LABEL} strokeDasharray="3 4" strokeWidth={0.7} opacity={0.6} />
                ))}
                <path d={`${socPath} L${x(24)},${BAT.top + BAT.h} L${x(0)},${BAT.top + BAT.h} Z`} fill={ENERGY_COLORS.battery} opacity={0.16} />
                <path d={socPath} fill="none" stroke={ENERGY_COLORS.battery} strokeWidth={2} strokeLinejoin="round" />
                <text x={W - R - 4} y={BAT.top + 11} textAnchor="end" fontSize={10} fill={LABEL}>
                  {Math.round(cap)} kWh capacity
                </text>

                {/* EV lane */}
                <text x={L - 8} y={EV.top + EV.h / 2 + 4} textAnchor="end" fontSize={11} fill={LABEL}>
                  EV
                </text>
                <rect x={x(ev.available_from_hour)} y={EV.top} width={(ev.deadline_hour - ev.available_from_hour) * CW} height={EV.h} fill="var(--chart-ev-window)" stroke="var(--chart-ev-window-stroke)" strokeWidth={0.8} />
                {s.ev_charge_kw.map((kw, h) =>
                  kw > 0.05 ? (
                    <rect key={h} className="dispatch-bar" x={x(h) + 3} width={CW - 6} style={{ y: EV.top + EV.h * (1 - kw / ev.max_charge_kw), height: (EV.h * kw) / ev.max_charge_kw }} fill={ENERGY_COLORS.ev} opacity={0.85} />
                  ) : null,
                )}

                {/* Tariff lane */}
                <text x={L - 8} y={TAR.top + 11} textAnchor="end" fontSize={11} fill={LABEL}>
                  Price
                </text>
                {tariff.map((v, h) => (
                  <rect key={h} x={x(h) + 1} y={TAR.top} width={CW - 2} height={TAR.h} rx={1.5} fill="var(--color-energy-solar)" opacity={tariffShade(v)} />
                ))}

                {/* Hour ticks */}
                {[0, 3, 6, 9, 12, 15, 18, 21, 24].map((t) => (
                  <text key={t} x={x(t)} y={H - 12} textAnchor={t === 0 ? 'start' : t === 24 ? 'end' : 'middle'} fontSize={10} fill={LABEL} className="tabular">
                    {formatHour(t)}
                  </text>
                ))}

                {/* Hover and selection */}
                {hover !== null && hover !== hour && <rect x={x(hover)} y={BAL.top - 8} width={CW} height={TAR.top + TAR.h - BAL.top + 12} fill="var(--chart-hover-fill)" />}
                <rect
                  x={0}
                  y={BAL.top - 8}
                  width={CW}
                  height={TAR.top + TAR.h - BAL.top + 12}
                  fill="var(--chart-select-fill)"
                  stroke="var(--color-fg)"
                  strokeWidth={1.2}
                  style={{ transform: `translateX(${x(hour)}px)` }}
                  className="pointer-events-none transition-transform duration-300 ease-out"
                />
                <circle cx={x(hour + 1)} cy={socY(s.battery_soc_kwh[hour])} r={3.5} fill={ENERGY_COLORS.battery} />

                {Array.from({ length: 24 }, (_, h) => (
                  <rect key={h} x={x(h)} y={0} width={CW} height={H - 24} fill="transparent" className="cursor-pointer" onMouseEnter={() => setHover(h)} onClick={() => onHour(h)} />
                ))}
              </svg>
            </div>
          </div>

          <div className="mt-2 space-y-1.5 px-1 text-[11px] text-fg-subtle" aria-label="Dispatch board legend" role="group">
            {(
              [
                ['Where power came from (above)', SUPPLY.filter((layer) => !layer.hatch)],
                ['What used it (below)', USE.filter((layer) => !layer.hatch)],
                ['Wasted or cut', [...SUPPLY, ...USE].filter((layer) => layer.hatch)],
              ] as const
            ).map(([heading, layers]) => (
              <div key={heading} className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <span className="w-full font-medium text-fg-muted sm:w-auto">{heading}</span>
                <ul className="contents">
                  {layers.map((layer) => (
                    <li key={layer.key} className="inline-flex items-center gap-1.5">
                      <Swatch layer={layer} />
                      {layer.label}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-0 w-4 border-t border-dashed border-fg" />
                {otherLabel} grid use
              </li>
              <li className="inline-flex items-center gap-1.5">
                <span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-energy-solar/60" />
                Price (brighter costs more)
              </li>
            </ul>
          </div>
        </div>

        <aside aria-label="Dispatch inspector" className="border-t border-line bg-surface-900/50 p-4 sm:p-5 @[1000px]:border-l @[1000px]:border-t-0">
          <p className="text-[13px] font-medium text-fg-subtle">{hover !== null && hover !== hour ? 'Hovered hour' : 'Selected hour'}</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-fg tabular">{formatHourRange(shown)}</p>
          <p className={cn('mt-0.5 text-xs', grid.availability[shown] ? 'text-fg-subtle' : 'text-danger')}>
            {grid.availability[shown] ? `Price ${formatInr(tariff[shown], 2)}/kWh` : 'Blackout'}
          </p>
          <table className="mt-3 w-full text-xs" aria-label={`The hour ${formatHourRange(shown)}, with and without GridWise`}>
            <thead>
              <tr className="text-fg-subtle">
                <th scope="col" className="pb-1.5 text-left font-normal">
                  kW
                </th>
                <th scope="col" className="pb-1.5 text-right font-normal">
                  Without
                </th>
                <th scope="col" className="pb-1.5 text-right font-normal">
                  With
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="py-1 text-left font-normal text-fg-muted">
                    <span className="inline-flex items-center gap-1.5">
                      {row.layer && <Swatch layer={row.layer} />}
                      {row.label}
                    </span>
                  </th>
                  <td className={cn('py-1 text-right tabular', view === 'baseline' ? 'text-fg' : 'text-fg-muted')}>{row.get(run.baseline_schedule)}</td>
                  <td className={cn('py-1 text-right tabular', view === 'optimized' ? 'text-fg' : 'text-fg-muted')}>{row.get(run.optimized_schedule)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </aside>
      </div>
    </section>
  )
}
