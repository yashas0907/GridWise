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
  const batteryPower = b.mode === 'charging' ? `filling ${formatPower(b.chargeKw)}` : b.mode === 'discharging' ? `giving ${formatPower(b.dischargeKw)}` : b.mode === 'idle' ? 'resting' : b.mode
  return [
    { label: 'Hour', value: formatHourRange(t.hour), caption: t.gridAvailable ? 'Grid on' : 'Blackout', tone: t.gridAvailable ? undefined : 'danger' },
    {
      label: 'Campus needs',
      value: formatPower(t.totalDemandKw),
      caption: `Buildings ${formatNumber(crit.demandKw !== null && flex.demandKw !== null ? crit.demandKw + flex.demandKw : null)} kW + cars ${formatNumber(t.ev.chargeKw)} kW`,
    },
    {
      label: 'From the grid',
      value: t.gridAvailable ? formatPower(t.grid.importKw) : 'Blackout',
      caption: t.gridAvailable ? `Limit ${formatPower(t.grid.limitKw, 0)}` : 'Disconnected, 0 kW',
      tone: t.gridAvailable ? undefined : 'danger',
    },
    { label: 'Solar used', value: formatPower(t.solar.usedKw), caption: `of ${formatPower(t.solar.availableKw)} made` },
    { label: 'Battery', value: formatPercent(socPercent(t), 0), caption: `${formatEnergy(b.socEndKwh, 0)}, ${batteryPower}` },
    {
      label: 'Essential, powered',
      value: formatPower(crit.servedKw),
      caption: critShort ? `${formatPower(crit.unservedKw)} short` : `${formatPercent(crit.servedPercent, 0)} of what they need`,
      tone: critShort ? 'danger' : undefined,
    },
    {
      label: 'Flexible, powered',
      value: formatPower(flex.servedKw),
      caption: flexShort ? `${formatPower(flex.unservedKw)} paused` : `${formatPercent(flex.servedPercent, 0)} of what they need`,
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
      aria-label={`Selected hour, ${data.view === 'optimized' ? 'with' : 'without'} GridWise`}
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
              'mt-0.5 text-[11px] leading-snug tabular [overflow-wrap:anywhere]',
              tile.tone === 'danger' ? 'text-danger' : tile.tone === 'warning' ? 'text-warning' : 'text-fg-subtle',
            )}
          >
            {tile.caption}
          </dd>
        </div>
      ))}
    </dl>
  )
}
