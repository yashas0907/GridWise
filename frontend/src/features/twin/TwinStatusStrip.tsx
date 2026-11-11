import { cn } from '../../design'
import { formatEnergy, formatHourRange, formatNumber, formatPercent, formatPower } from '../../domain/format'
import { FLOW_EPSILON_KW, type TwinHour } from '../../domain/twin'
import { socPercent } from './cards'

interface Tile {
  label: string
  value: string
  caption: string
  tone?: 'danger' | 'warning'
}

function tiles(t: TwinHour): Tile[] {
  const crit = t.critical
  const flex = t.flexible
  const critShort = crit.unservedKw !== null && crit.unservedKw > FLOW_EPSILON_KW
  const flexShort = flex.unservedKw !== null && flex.unservedKw > FLOW_EPSILON_KW
  const b = t.battery
  const batteryPower = b.mode === 'charging' ? `charging ${formatPower(b.chargeKw)}` : b.mode === 'discharging' ? `discharging ${formatPower(b.dischargeKw)}` : b.mode
  return [
    { label: 'Hour', value: formatHourRange(t.hour), caption: t.gridAvailable ? 'Grid available' : 'Grid outage', tone: t.gridAvailable ? undefined : 'danger' },
    {
      label: 'Total demand',
      value: formatPower(t.totalDemandKw),
      caption: `Buildings ${formatNumber(crit.demandKw !== null && flex.demandKw !== null ? crit.demandKw + flex.demandKw : null)} kW + EV ${formatNumber(t.ev.chargeKw)} kW`,
    },
    {
      label: 'Grid import',
      value: t.gridAvailable ? formatPower(t.grid.importKw) : 'Outage',
      caption: t.gridAvailable ? `Limit ${formatPower(t.grid.limitKw, 0)}` : 'Disconnected, 0 kW',
      tone: t.gridAvailable ? undefined : 'danger',
    },
    { label: 'Solar used', value: formatPower(t.solar.usedKw), caption: `of ${formatPower(t.solar.availableKw)} generated` },
    { label: 'Battery', value: formatPercent(socPercent(t), 0), caption: `${formatEnergy(b.socEndKwh, 0)}, ${batteryPower}` },
    {
      label: 'Critical served',
      value: formatPower(crit.servedKw),
      caption: critShort ? `${formatPower(crit.unservedKw)} unserved` : `${formatPercent(crit.servedPercent, 0)} of demand`,
      tone: critShort ? 'danger' : undefined,
    },
    {
      label: 'Flexible served',
      value: formatPower(flex.servedKw),
      caption: flexShort ? `${formatPower(flex.unservedKw)} unserved` : `${formatPercent(flex.servedPercent, 0)} of demand`,
      tone: flexShort ? 'warning' : undefined,
    },
    {
      label: 'EV charging',
      value: formatPower(t.ev.chargeKw),
      caption: `${formatEnergy(t.ev.deliveredKwh, 0)} of ${formatEnergy(t.ev.requiredKwh, 0)} delivered`,
    },
  ]
}

/** The selected hour in eight numbers. Power in kW, stored energy in kWh. */
export function TwinStatusStrip({ data, live }: { data: TwinHour; live: boolean }) {
  return (
    <dl
      aria-label={`Selected hour, ${data.view} schedule`}
      aria-live={live ? 'polite' : 'off'}
      className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-4 2xl:grid-cols-8"
    >
      {tiles(data).map((tile) => (
        <div key={tile.label} className="min-w-0 bg-surface-900 px-4 py-3">
          <dt className="text-xs text-fg-muted">{tile.label}</dt>
          <dd className={cn('mt-1 truncate text-lg font-semibold leading-tight tabular', tile.tone === 'danger' ? 'text-danger' : 'text-fg')}>
            {tile.value}
          </dd>
          <dd
            className={cn(
              'mt-0.5 truncate text-[11px] tabular',
              tile.tone === 'danger' ? 'text-danger' : tile.tone === 'warning' ? 'text-warning' : 'text-fg-subtle',
            )}
            title={tile.caption}
          >
            {tile.caption}
          </dd>
        </div>
      ))}
    </dl>
  )
}
