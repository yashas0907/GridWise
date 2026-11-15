import { useId } from 'react'
import type { OptimizationRunResponse } from '../../../api/types'
import { ENERGY_COLORS } from '../../../domain/energy'
import { formatEnergy, formatNumber } from '../../../domain/format'
import type { ScheduleView } from '../../../domain/resilience'
import { dailyFlows, type DailyFlows } from './flows'

const W = 560
const H = 330
const NODE = 12
const GAP = 14
const LEFT = 92
const BUS_X = 276
const RIGHT = W - 104
const LABEL = 'var(--chart-label)'

interface Seg {
  key: string
  label: string
  kwh: number
  color: string
}

/** Lays out segments top-down from y with a gap between non-empty ones; returns [y0,y1] per key. */
function column(segs: Seg[], k: number, top: number): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>()
  let y = top
  for (const s of segs) {
    const h = s.kwh * k
    out.set(s.key, [y, y + h])
    if (h > 0.5) y += h + GAP
  }
  return out
}

/** A band from [a0,a1] at x0 to [b0,b1] at x1, curved like a cable. */
function band(x0: number, a: [number, number], x1: number, b: [number, number]): string {
  const m = (x0 + x1) / 2
  return `M${x0},${a[0]} C${m},${a[0]} ${m},${b[0]} ${x1},${b[0]} L${x1},${b[1]} C${m},${b[1]} ${m},${a[1]} ${x0},${a[1]} Z`
}

function Diagram({ flows, k, title }: { flows: DailyFlows; k: number; title: string }) {
  const uid = useId().replace(/:/g, '')
  const sources: Seg[] = [
    { key: 'grid', label: 'Grid', kwh: flows.grid, color: ENERGY_COLORS.grid },
    { key: 'solar', label: 'Solar used', kwh: flows.solarUsed, color: ENERGY_COLORS.solar },
    { key: 'discharge', label: 'Battery out', kwh: flows.discharge, color: ENERGY_COLORS.battery },
  ]
  const uses: Seg[] = [
    { key: 'critical', label: 'Critical', kwh: flows.critical, color: ENERGY_COLORS.critical },
    { key: 'flexible', label: 'Flexible', kwh: flows.flexible, color: ENERGY_COLORS.flexible },
    { key: 'ev', label: 'EV', kwh: flows.ev, color: ENERGY_COLORS.ev },
    { key: 'charge', label: 'Battery in', kwh: flows.charge, color: ENERGY_COLORS.battery },
  ]
  const top = 24
  // Curtailed solar hangs under the solar node, so the solar slot holds used + curtailed.
  const left = column(sources.map((s) => (s.key === 'solar' ? { ...s, kwh: s.kwh + flows.solarCurtailed } : s)), k, top)
  const solarSlot = left.get('solar')!
  left.set('solar', [solarSlot[0], solarSlot[0] + flows.solarUsed * k])
  // Unserved demand extends the load's node, hatched: wanted, never delivered.
  const unservedOf = (key: string) => (key === 'critical' ? flows.criticalUnserved : key === 'flexible' ? flows.flexibleUnserved : 0)
  const right = column(uses.map((s) => ({ ...s, kwh: s.kwh + unservedOf(s.key) })), k, top)
  for (const s of uses) {
    const slot = right.get(s.key)!
    right.set(s.key, [slot[0], slot[0] + s.kwh * k])
  }
  const busH = flows.bus * k
  const bus: [number, number] = [top, top + busH]
  // Bands stack on the bus edge in the same order as the nodes, without gaps.
  let inY = bus[0]
  let outY = bus[0]
  const unserved = { critical: flows.criticalUnserved, flexible: flows.flexibleUnserved }
  const solarBottom = left.get('solar')![1]
  // Labels never overlap: each starts at its node or below the previous label.
  let leftLabel = 0
  let rightLabel = 0

  const summary =
    `${title}: ${formatEnergy(flows.bus, 0)} through the campus bus over the day. ` +
    `In: grid ${formatEnergy(flows.grid, 0)}, solar ${formatEnergy(flows.solarUsed, 0)}, battery ${formatEnergy(flows.discharge, 0)}. ` +
    `Out: critical ${formatEnergy(flows.critical, 0)}, flexible ${formatEnergy(flows.flexible, 0)}, EV ${formatEnergy(flows.ev, 0)}, battery charging ${formatEnergy(flows.charge, 0)}. ` +
    `Curtailed solar ${formatEnergy(flows.solarCurtailed, 0)}; not served: critical ${formatEnergy(unserved.critical, 0)}, flexible ${formatEnergy(unserved.flexible, 0)}.`

  return (
    <figure className="min-w-0">
      <figcaption className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span className="font-semibold text-fg">{title}</span>
        <span className="text-xs text-fg-subtle tabular">{formatEnergy(flows.bus, 0)} through the bus</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mx-auto block h-auto w-full max-w-[680px]" role="img" aria-label={summary}>
        <defs>
          {(['solar', 'critical', 'flexible'] as const).map((key) => (
            <pattern key={key} id={`${uid}-${key}`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="5" stroke={key === 'solar' ? ENERGY_COLORS.solar : key === 'critical' ? ENERGY_COLORS.unservedCritical : ENERGY_COLORS.unservedFlexible} strokeWidth="1.5" />
            </pattern>
          ))}
        </defs>

        {sources.map((s) => {
          const a = left.get(s.key)!
          if (a[1] - a[0] < 0.2) return null
          const b: [number, number] = [inY, inY + (a[1] - a[0])]
          inY = b[1]
          return <path key={s.key} d={band(LEFT + NODE, a, BUS_X, b)} fill={s.color} opacity={0.32} />
        })}
        {uses.map((s) => {
          const b = right.get(s.key)!
          if (b[1] - b[0] < 0.2) return null
          const a: [number, number] = [outY, outY + (b[1] - b[0])]
          outY = a[1]
          return <path key={s.key} d={band(BUS_X + NODE, a, RIGHT, b)} fill={s.color} opacity={0.3} />
        })}

        {/* Curtailed solar hangs under the solar node: available, never delivered. */}
        {flows.solarCurtailed * k > 0.5 && (
          <g>
            <rect x={LEFT} y={solarBottom} width={NODE} height={flows.solarCurtailed * k} fill={`url(#${uid}-solar)`} stroke={ENERGY_COLORS.solar} strokeWidth={0.6} />
            <text x={LEFT - 6} y={solarBottom + Math.min(flows.solarCurtailed * k, 30) / 2 + 4} textAnchor="end" fontSize={10} fill={LABEL}>
              curtailed {formatNumber(flows.solarCurtailed, 0)}
            </text>
          </g>
        )}

        {sources.map((s) => {
          const [y0, y1] = left.get(s.key)!
          if (y1 - y0 < 0.2) return null
          const ly = Math.max(y0, leftLabel)
          leftLabel = ly + 30
          return (
            <g key={s.key}>
              <rect x={LEFT} y={y0} width={NODE} height={y1 - y0} fill={s.color} />
              <text x={LEFT - 6} y={ly + 11} textAnchor="end" fontSize={12} fill="var(--color-fg)">
                {s.label}
              </text>
              <text x={LEFT - 6} y={ly + 24} textAnchor="end" fontSize={10} fill={LABEL} className="tabular">
                {formatNumber(s.kwh, 0)} kWh
              </text>
            </g>
          )
        })}

        <rect x={BUS_X} y={bus[0]} width={NODE} height={busH} fill="var(--color-emerald)" />
        <text x={BUS_X + NODE / 2} y={bus[0] - 8} textAnchor="middle" fontSize={10} fill={LABEL}>
          Campus bus
        </text>

        {uses.map((s) => {
          const [y0, y1] = right.get(s.key)!
          const short = s.key === 'critical' || s.key === 'flexible' ? unserved[s.key] * k : 0
          if (y1 - y0 < 0.2 && short < 0.5) return null
          const ly = Math.max(y0, rightLabel)
          rightLabel = ly + (short > 0.5 ? 43 : 30)
          return (
            <g key={s.key}>
              <rect x={RIGHT} y={y0} width={NODE} height={y1 - y0} fill={s.color} />
              {short > 0.5 && (
                <rect x={RIGHT} y={y1} width={NODE} height={short} fill={`url(#${uid}-${s.key})`} stroke={s.key === 'critical' ? ENERGY_COLORS.unservedCritical : ENERGY_COLORS.unservedFlexible} strokeWidth={0.6} />
              )}
              <text x={RIGHT + NODE + 6} y={ly + 11} fontSize={12} fill="var(--color-fg)">
                {s.label}
              </text>
              <text x={RIGHT + NODE + 6} y={ly + 24} fontSize={10} fill={LABEL} className="tabular">
                {formatNumber(s.kwh, 0)} kWh
              </text>
              {short > 0.5 && (
                <text x={RIGHT + NODE + 6} y={ly + 37} fontSize={10} fill={s.key === 'critical' ? ENERGY_COLORS.unservedCritical : ENERGY_COLORS.unservedFlexible} className="tabular">
                  {formatNumber(s.key === 'critical' ? unserved.critical : unserved.flexible, 0)} not served
                </text>
              )}
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

/**
 * Where each schedule's energy came from and went over the day, through the campus bus. Both
 * diagrams share one scale, so a band of the same width is the same energy in either.
 */
export function EnergySankey({ run }: { run: OptimizationRunResponse }) {
  const views: ScheduleView[] = ['baseline', 'optimized']
  const flows = { baseline: dailyFlows(run, 'baseline'), optimized: dailyFlows(run, 'optimized') }
  // The taller side of either diagram sets one shared scale (kWh to px), leaving room for gaps.
  const tallest = Math.max(
    ...views.map((v) => {
      const f = flows[v]
      return Math.max(f.grid + f.solarUsed + f.solarCurtailed + f.discharge, f.critical + f.criticalUnserved + f.flexible + f.flexibleUnserved + f.ev + f.charge)
    }),
  )
  const k = (H - 24 - 3 * GAP - 12) / Math.max(1, tallest)
  return (
    <div className="grid grid-cols-1 gap-8 2xl:grid-cols-2">
      {views.map((v) => (
        <Diagram key={v} flows={flows[v]} k={k} title={v === 'optimized' ? 'Optimized' : 'Baseline'} />
      ))}
    </div>
  )
}
