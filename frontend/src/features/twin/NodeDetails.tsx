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
    { label: 'Import', value: (t) => formatPower(t.grid.importKw) },
    { label: 'Availability', value: (t) => (t.gridAvailable ? 'Available' : 'Outage') },
  ],
  solar: [
    { label: 'Used', value: (t) => formatPower(t.solar.usedKw) },
    { label: 'Curtailed', value: (t) => formatPower(t.solar.curtailedKw) },
  ],
  battery: [
    { label: 'Charging', value: (t) => formatPower(t.battery.chargeKw) },
    { label: 'Discharging', value: (t) => formatPower(t.battery.dischargeKw) },
    { label: 'Stored at start of hour', value: (t) => formatEnergy(t.battery.socStartKwh) },
    { label: 'Stored at end of hour', value: (t) => formatEnergy(t.battery.socEndKwh) },
    { label: 'State of charge, end of hour', value: (t) => formatPercent(socPercent(t)) },
  ],
  critical: [
    { label: 'Served', value: (t) => formatPower(t.critical.servedKw) },
    { label: 'Unserved', value: (t) => formatPower(t.critical.unservedKw), emphasis: true },
    { label: 'Share served', value: (t) => formatPercent(t.critical.servedPercent) },
  ],
  flexible: [
    { label: 'Served', value: (t) => formatPower(t.flexible.servedKw) },
    { label: 'Unserved', value: (t) => formatPower(t.flexible.unservedKw), emphasis: true },
    { label: 'Share served', value: (t) => formatPercent(t.flexible.servedPercent) },
  ],
  ev: [
    { label: 'Charging power', value: (t) => formatPower(t.ev.chargeKw) },
    { label: 'Delivered by end of hour', value: (t) => formatEnergy(t.ev.deliveredKwh) },
    { label: 'Day shortfall', value: (t) => formatEnergy(t.ev.dayShortfallKwh), emphasis: true },
  ],
  bus: [
    { label: 'Grid import', value: (t) => formatPower(t.grid.importKw) },
    { label: 'Solar used', value: (t) => formatPower(t.solar.usedKw) },
    { label: 'Battery discharging', value: (t) => formatPower(t.battery.dischargeKw) },
    { label: 'Supplied', value: (t) => formatPower(t.bus.supplyKw), emphasis: true },
    { label: 'Critical served', value: (t) => formatPower(t.critical.servedKw) },
    { label: 'Flexible served', value: (t) => formatPower(t.flexible.servedKw) },
    { label: 'EV charging', value: (t) => formatPower(t.ev.chargeKw) },
    { label: 'Battery charging', value: (t) => formatPower(t.battery.chargeKw) },
    { label: 'Used', value: (t) => formatPower(t.bus.useKw), emphasis: true },
    { label: 'Difference', value: (t) => formatPower(t.bus.residualKw, 3) },
  ],
}

/** Scenario inputs: the same in both schedules. */
function facts(node: TwinNodeId, t: TwinHour): Array<[string, string]> {
  switch (node) {
    case 'grid':
      return [
        ['Import limit', formatPower(t.grid.limitKw, 0)],
        ['Tariff this hour', t.grid.tariffInrPerKwh === null ? '—' : `${formatInr(t.grid.tariffInrPerKwh, 2)} per kWh`],
        ['Carbon intensity', t.grid.carbonKgPerKwh === null ? '—' : `${formatNumber(t.grid.carbonKgPerKwh, 2)} kg CO₂e per kWh`],
      ]
    case 'solar':
      return [
        ['Forecast', formatPower(t.solar.forecastKw)],
        ['Solar reduction this hour', t.solar.multiplier < 1 - 1e-9 ? `Runs at ${formatPercent(t.solar.multiplier * 100, 0)} of forecast` : 'None, as forecast'],
        ['Solar available this hour', formatPower(t.solar.availableKw)],
      ]
    case 'battery':
      return [
        ['Capacity', formatEnergy(t.battery.capacityKwh, 0)],
        ['Allowed range', `${formatNumber(t.battery.minSocKwh, 0)} to ${formatNumber(t.battery.maxSocKwh, 0)} kWh`],
        ['Power limits', `${formatPower(t.battery.maxChargeKw, 0)} charge, ${formatPower(t.battery.maxDischargeKw, 0)} discharge`],
        ['Efficiency', `${formatPercent(t.battery.chargeEfficiency * 100, 0)} charging, ${formatPercent(t.battery.dischargeEfficiency * 100, 0)} discharging`],
      ]
    case 'critical':
    case 'flexible':
      return [['Demand this hour', formatPower(t[node].demandKw)]]
    case 'ev':
      return [
        ['Plugged in', `${formatHour(t.ev.windowStart)}–${formatHour(t.ev.windowEnd)}`],
        ['Required by the end of the window', formatEnergy(t.ev.requiredKwh, 0)],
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
        ? `The grid supplies ${formatPower(t.grid.importKw)}, within its ${formatPower(t.grid.limitKw, 0)} import limit.`
        : 'Grid outage: nothing can be imported this hour, so the campus runs on solar and the battery.'
    case 'solar':
      return pos(t.solar.availableKw)
        ? `Solar can produce ${formatPower(t.solar.availableKw)} this hour and the schedule uses ${formatPower(t.solar.usedKw)}` +
            (pos(t.solar.curtailedKw) ? `; ${formatPower(t.solar.curtailedKw)} is curtailed (left unused).` : '.')
        : 'No solar generation this hour.'
    case 'battery': {
      const b = t.battery
      const range = `${formatEnergy(b.socStartKwh)} to ${formatEnergy(b.socEndKwh)}`
      if (b.mode === 'discharging') return `Discharging ${formatPower(b.dischargeKw)} into the campus; stored energy falls from ${range}.`
      if (b.mode === 'charging') return `Charging ${formatPower(b.chargeKw)} from the campus bus; stored energy rises from ${range}.`
      if (b.mode === 'idle') return `Idle: stored energy stays at ${formatEnergy(b.socEndKwh)}.`
      return 'Battery values are not available for this hour.'
    }
    case 'critical':
    case 'flexible': {
      const l = t[node]
      const name = node === 'critical' ? 'critical' : 'flexible'
      return pos(l.unservedKw)
        ? `${formatPower(l.servedKw)} of ${formatPower(l.demandKw)} ${name} demand is served; ${formatPower(l.unservedKw)} is not.`
        : `All ${formatPower(l.demandKw)} of ${name} demand is served.`
    }
    case 'ev':
      return t.ev.pluggedIn
        ? `The fleet is plugged in and charging at ${formatPower(t.ev.chargeKw)}; ${formatEnergy(t.ev.deliveredKwh, 0)} of ${formatEnergy(t.ev.requiredKwh, 0)} delivered so far.`
        : `The fleet is plugged in only ${formatHour(t.ev.windowStart)}–${formatHour(t.ev.windowEnd)}; ${formatEnergy(t.ev.deliveredKwh, 0)} delivered by the end of this hour.`
    case 'bus':
      return `Supply and use balance at ${formatPower(t.bus.supplyKw)}. The bus is a balance point: the optimizer does not decide which source supplies which load, so the twin does not show that.`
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

      <table className="w-full text-sm" aria-label={`${title}, ${formatHourRange(hour)}, both schedules`}>
        <thead>
          <tr className="text-xs text-fg-subtle">
            <th scope="col" className="py-1.5 pr-2 text-left font-normal">
              <span className="sr-only">Value</span>
            </th>
            {(['baseline', 'optimized'] as const).map((v) => (
              <th key={v} scope="col" className={cn('rounded-t-[4px] px-2 py-1.5 text-right font-medium', viewColumn(v))}>
                {v === 'baseline' ? 'Baseline' : 'Optimized'}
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
