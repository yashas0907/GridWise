import type { OptimizationRunResponse } from '../../api/types'
import { cn, HourScrubber } from '../../design'
import { formatEnergy, formatPower } from '../../domain/format'
import { outageFlags } from '../../domain/resilience'

interface HourInspectorProps {
  run: OptimizationRunResponse
  hour: number
  onSelectHour: (hour: number) => void
}

/** Both schedules side by side for one hour, straight from the backend arrays. */
export function HourInspector({ run, hour, onSelectHour }: HourInspectorProps) {
  const b = run.baseline_schedule
  const o = run.optimized_schedule
  const outages = outageFlags(run.scenario)
  const outageHours = outages.flatMap((down, h) => (down ? [h] : []))
  const solarAvailable = run.scenario.solar_generation_kw[hour] * run.scenario.solar_multiplier[hour]
  const down = outages[hour]

  const rows: Array<{ label: string; baseline: string; optimized: string; alert?: 'critical' | 'flexible' }> = [
    {
      label: 'From the grid',
      baseline: down ? 'Blackout' : formatPower(b.grid_import_kw[hour]),
      optimized: down ? 'Blackout' : formatPower(o.grid_import_kw[hour]),
    },
    { label: 'Solar used', baseline: formatPower(b.solar_used_kw[hour]), optimized: formatPower(o.solar_used_kw[hour]) },
    {
      label: 'Battery',
      baseline: batteryText(b.battery_discharge_kw[hour], b.battery_charge_kw[hour]),
      optimized: batteryText(o.battery_discharge_kw[hour], o.battery_charge_kw[hour]),
    },
    {
      label: 'In the battery, end of hour',
      baseline: formatEnergy(b.battery_soc_kwh[hour]),
      optimized: formatEnergy(o.battery_soc_kwh[hour]),
    },
    {
      label: 'Essential, powered',
      baseline: formatPower(b.critical_served_kw[hour]),
      optimized: formatPower(o.critical_served_kw[hour]),
    },
    {
      label: 'Essential, lost',
      baseline: formatPower(b.critical_unserved_kw[hour]),
      optimized: formatPower(o.critical_unserved_kw[hour]),
      alert: 'critical',
    },
    {
      label: 'Flexible, powered',
      baseline: formatPower(b.flexible_served_kw[hour]),
      optimized: formatPower(o.flexible_served_kw[hour]),
    },
    {
      label: 'Flexible, paused',
      baseline: formatPower(b.flexible_unserved_kw[hour]),
      optimized: formatPower(o.flexible_unserved_kw[hour]),
      alert: 'flexible',
    },
    { label: 'EV charging', baseline: formatPower(b.ev_charge_kw[hour]), optimized: formatPower(o.ev_charge_kw[hour]) },
  ]

  const tone = (text: string, alert?: 'critical' | 'flexible') =>
    alert && text !== formatPower(0) ? (alert === 'critical' ? 'text-danger' : 'text-warning') : 'text-fg'

  return (
    <div className="space-y-4">
      <HourScrubber hour={hour} onChange={onSelectHour} markedHours={outageHours} markedLabel="Blackout" />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-muted">
        <span className={down ? 'font-medium text-danger' : undefined}>{down ? 'Blackout this hour' : 'Grid on'}</span>
        <span>Sun available {formatPower(solarAvailable)}</span>
      </div>
      <table aria-label="Selected hour, with and without GridWise" className="w-full text-sm">
        <thead>
          <tr className="text-xs text-fg-subtle">
            <th scope="col" className="pb-2 text-left font-normal">
              This hour
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              Without GridWise
            </th>
            <th scope="col" className="pb-2 text-right font-normal">
              With GridWise
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.label}>
              <th scope="row" className="py-1.5 text-left font-normal text-fg-muted">
                {row.label}
              </th>
              <td className={cn('py-1.5 text-right tabular', tone(row.baseline, row.alert))}>{row.baseline}</td>
              <td className={cn('py-1.5 text-right tabular', tone(row.optimized, row.alert))}>{row.optimized}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function batteryText(discharge: number, charge: number): string {
  if (discharge > 0.05) return `Giving ${formatPower(discharge)}`
  if (charge > 0.05) return `Filling ${formatPower(charge)}`
  return 'Resting'
}
