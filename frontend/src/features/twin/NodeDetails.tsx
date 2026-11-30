import type { OptimizationRunResponse } from '../../api/types'
import { cn } from '../../design'
import { formatEnergy, formatHour, formatHourRange, formatInr, formatNumber, formatPercent, formatPower } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { FLOW_EPSILON_KW, twinHour, type TwinHour, type TwinNodeId } from '../../domain/twin'
import { NODE_TITLES, socPercent } from './cards'

type Row = { label: string; value: (t: TwinHour) => string; emphasis?: boolean }

const pos = (v: number | null): v is number => v !== null && v > FLOW_EPSILON_KW

/** Hourly values that differ between the schedules: shown for both, side by side. */
const ROWS: Record<TwinNodeId, Row[]> = {
  grid: [
    { label: 'Supplying', value: (t) => formatPower(t.grid.importKw) },
    { label: 'Status', value: (t) => (t.gridAvailable ? 'On' : 'Blackout') },
  ],
  solar: [
    { label: 'Used', value: (t) => formatPower(t.solar.usedKw) },
    { label: 'Wasted (not used)', value: (t) => formatPower(t.solar.curtailedKw) },
  ],
  battery: [
    { label: 'Filling', value: (t) => formatPower(t.battery.chargeKw) },
    { label: 'Giving power', value: (t) => formatPower(t.battery.dischargeKw) },
    { label: 'Stored at start of hour', value: (t) => formatEnergy(t.battery.socStartKwh) },
    { label: 'Stored at end of hour', value: (t) => formatEnergy(t.battery.socEndKwh) },
    { label: 'How full, end of hour', value: (t) => formatPercent(socPercent(t)) },
  ],
  critical: [
    { label: 'Powered', value: (t) => formatPower(t.critical.servedKw) },
    { label: 'Without power', value: (t) => formatPower(t.critical.unservedKw), emphasis: true },
    { label: 'Share powered', value: (t) => formatPercent(t.critical.servedPercent) },
  ],
  flexible: [
    { label: 'Powered', value: (t) => formatPower(t.flexible.servedKw) },
    { label: 'Without power', value: (t) => formatPower(t.flexible.unservedKw), emphasis: true },
    { label: 'Share powered', value: (t) => formatPercent(t.flexible.servedPercent) },
  ],
  ev: [
    { label: 'Charging power', value: (t) => formatPower(t.ev.chargeKw) },
    { label: 'Delivered by end of hour', value: (t) => formatEnergy(t.ev.deliveredKwh) },
    { label: 'Charging missed today', value: (t) => formatEnergy(t.ev.dayShortfallKwh), emphasis: true },
  ],
  bus: [
    { label: 'From the grid', value: (t) => formatPower(t.grid.importKw) },
    { label: 'Solar used', value: (t) => formatPower(t.solar.usedKw) },
    { label: 'From the battery', value: (t) => formatPower(t.battery.dischargeKw) },
    { label: 'Total in', value: (t) => formatPower(t.bus.supplyKw), emphasis: true },
    { label: 'To essential buildings', value: (t) => formatPower(t.critical.servedKw) },
    { label: 'To flexible buildings', value: (t) => formatPower(t.flexible.servedKw) },
    { label: 'EV charging', value: (t) => formatPower(t.ev.chargeKw) },
    { label: 'Into the battery', value: (t) => formatPower(t.battery.chargeKw) },
    { label: 'Total out', value: (t) => formatPower(t.bus.useKw), emphasis: true },
    { label: 'Difference', value: (t) => formatPower(t.bus.residualKw, 3) },
  ],
}

/** Scenario inputs: the same in both schedules. */
function facts(node: TwinNodeId, t: TwinHour): Array<[string, string]> {
  switch (node) {
    case 'grid':
      return [
        ['Most it can supply', formatPower(t.grid.limitKw, 0)],
        ['Price this hour', t.grid.tariffInrPerKwh === null ? '—' : `${formatInr(t.grid.tariffInrPerKwh, 2)} per kWh`],
        ['Carbon per kWh', t.grid.carbonKgPerKwh === null ? '—' : `${formatNumber(t.grid.carbonKgPerKwh, 2)} kg CO₂e per kWh`],
      ]
    case 'solar':
      return [
        ['Normal output', formatPower(t.solar.forecastKw)],
        ['Clouds this hour', t.solar.multiplier < 1 - 1e-9 ? `Only ${formatPercent(t.solar.multiplier * 100, 0)} of normal sun` : 'None, normal sun'],
        ['Solar available this hour', formatPower(t.solar.availableKw)],
      ]
    case 'battery':
      return [
        ['Capacity', formatEnergy(t.battery.capacityKwh, 0)],
        ['Safe range', `${formatNumber(t.battery.minSocKwh, 0)} to ${formatNumber(t.battery.maxSocKwh, 0)} kWh`],
        ['Fastest fill / give', `${formatPower(t.battery.maxChargeKw, 0)} in, ${formatPower(t.battery.maxDischargeKw, 0)} out`],
        ['Energy kept', `${formatPercent(t.battery.chargeEfficiency * 100, 0)} filling, ${formatPercent(t.battery.dischargeEfficiency * 100, 0)} giving`],
      ]
    case 'critical':
    case 'flexible':
      return [['Needed this hour', formatPower(t[node].demandKw)]]
    case 'ev':
      return [
        ['Plugged in', `${formatHour(t.ev.windowStart)}–${formatHour(t.ev.windowEnd)}`],
        ['Needed before they leave', formatEnergy(t.ev.requiredKwh, 0)],
        ['Charger limit', formatPower(t.ev.maxChargeKw, 0)],
      ]
    case 'bus':
      return []
  }
}

/** One sentence about the shown schedule, built only from its values. */
function explain(node: TwinNodeId, t: TwinHour): string {
  switch (node) {
    case 'grid':
      return t.gridAvailable
        ? `The grid supplies ${formatPower(t.grid.importKw)}, under its ${formatPower(t.grid.limitKw, 0)} limit.`
        : 'Blackout: no power from the grid this hour, so the campus runs on solar and the battery.'
    case 'solar':
      return pos(t.solar.availableKw)
        ? `The panels can make ${formatPower(t.solar.availableKw)} this hour and the campus uses ${formatPower(t.solar.usedKw)}` +
            (pos(t.solar.curtailedKw) ? `; ${formatPower(t.solar.curtailedKw)} goes unused.` : '.')
        : 'No sunshine this hour.'
    case 'battery': {
      const b = t.battery
      const range = `${formatEnergy(b.socStartKwh)} to ${formatEnergy(b.socEndKwh)}`
      if (b.mode === 'discharging') return `Giving ${formatPower(b.dischargeKw)} to the campus; stored energy falls from ${range}.`
      if (b.mode === 'charging') return `Filling at ${formatPower(b.chargeKw)}; stored energy rises from ${range}.`
      if (b.mode === 'idle') return `Resting: stored energy stays at ${formatEnergy(b.socEndKwh)}.`
      return 'Battery values are not available for this hour.'
    }
    case 'critical':
    case 'flexible': {
      const l = t[node]
      const name = 'These buildings'
      return pos(l.unservedKw)
        ? `${name} need ${formatPower(l.demandKw)} and get ${formatPower(l.servedKw)}; ${formatPower(l.unservedKw)} is cut.`
        : `${name} get all the ${formatPower(l.demandKw)} they need.`
    }
    case 'ev':
      return t.ev.pluggedIn
        ? `The cars are plugged in and charging at ${formatPower(t.ev.chargeKw)}; ${formatEnergy(t.ev.deliveredKwh, 0)} of ${formatEnergy(t.ev.requiredKwh, 0)} delivered so far.`
        : `The cars are plugged in only ${formatHour(t.ev.windowStart)}–${formatHour(t.ev.windowEnd)}; ${formatEnergy(t.ev.deliveredKwh, 0)} delivered by the end of this hour.`
    case 'bus':
      return `${formatPower(t.bus.supplyKw)} comes in and the same goes out. The hub only balances totals; it does not track which source feeds which building.`
  }
}

/** Details of the selected node for the selected hour, with both schedules side by side. */
export function NodeDetails({
  run,
  hour,
  view,
  node,
}: {
  run: OptimizationRunResponse
  hour: number
  view: ScheduleView
  node: TwinNodeId
}) {
  const shown = twinHour(run, view, hour)
  const both = { baseline: twinHour(run, 'baseline', hour), optimized: twinHour(run, 'optimized', hour) }
  const title = NODE_TITLES[node]
  const fixed = facts(node, shown)
  const viewColumn = (v: ScheduleView) => (v === view ? 'bg-surface-800 text-fg' : 'text-fg-muted')

  return (
    <div className="space-y-4" aria-live="polite">
      <div>
        <h3 className="text-sm font-semibold text-fg">
          {title}, {formatHourRange(hour)}
        </h3>
        <p className="mt-1 text-sm leading-relaxed text-fg-muted">{explain(node, shown)}</p>
      </div>

      <table className="w-full text-sm" aria-label={`${title}, ${formatHourRange(hour)}, with and without GridWise`}>
        <thead>
          <tr className="text-xs text-fg-subtle">
            <th scope="col" className="py-1.5 pr-2 text-left font-normal">
              <span className="sr-only">Value</span>
            </th>
            {(['baseline', 'optimized'] as const).map((v) => (
              <th key={v} scope="col" className={cn('rounded-t-[4px] px-2 py-1.5 text-right font-medium', viewColumn(v))}>
                {v === 'baseline' ? 'Without GridWise' : 'With GridWise'}
                {v === view && <span className="sr-only"> (shown)</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS[node].map((row) => (
            <tr key={row.label} className="border-t border-line">
              <th scope="row" className={cn('py-1.5 pr-2 text-left font-normal', row.emphasis ? 'text-fg' : 'text-fg-muted')}>
                {row.label}
              </th>
              {(['baseline', 'optimized'] as const).map((v) => (
                <td key={v} className={cn('whitespace-nowrap px-2 py-1.5 text-right tabular', viewColumn(v), row.emphasis && 'font-medium')}>
                  {row.value(both[v])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      {fixed.length > 0 && (
        <dl className="grid grid-cols-1 gap-2 text-xs">
          {fixed.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-3">
              <dt className="text-fg-subtle">{label}</dt>
              <dd className="text-fg-muted tabular">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {fixed.length > 0 && <p className="text-[11px] text-fg-subtle">Scenario inputs above are the same in both schedules.</p>}
    </div>
  )
}
