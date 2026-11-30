import type { OptimizationRunResponse } from '../../api/types'
import { cn } from '../../design'
import { formatHourRange, formatNumber } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { twinHour } from '../../domain/twin'

const COLUMNS = [
  'Grid',
  'From the grid',
  'Solar used',
  'Solar wasted',
  'Battery filling',
  'Battery giving',
  'In the battery, end of hour (kWh)',
  'Essential, powered',
  'Essential, without power',
  'Flexible, powered',
  'Flexible, paused',
  'EV charging',
]

/**
 * The whole day for the shown schedule as a table: the text alternative to the diagram.
 * It scrolls inside its own box, so the page never scrolls sideways.
 */
export function TwinDataTable({ run, view, hour, onSelectHour }: { run: OptimizationRunResponse; view: ScheduleView; hour: number; onSelectHour: (hour: number) => void }) {
  const rows = Array.from({ length: 24 }, (_, h) => twinHour(run, view, h))
  const n = (value: number | null) => formatNumber(value)
  return (
    <div tabIndex={0} role="region" aria-label="Hourly energy flows table, scrollable" className="max-w-full overflow-x-auto rounded-control border border-line">
      <table className="min-w-[960px] w-full text-xs" aria-label={`Hourly energy flows, ${view === 'optimized' ? 'with' : 'without'} GridWise (kW unless stated)`}>
        <thead className="bg-surface-800 text-fg-subtle">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-medium">
              Hour
            </th>
            {COLUMNS.map((column) => (
              <th key={column} scope="col" className="px-3 py-2 text-right font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr
              key={t.hour}
              className={cn('border-t border-line', t.hour === hour && 'bg-accent/10', !t.gridAvailable && 'text-danger')}
              aria-current={t.hour === hour ? 'true' : undefined}
            >
              <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-normal">
                <button type="button" className="tabular hover:text-fg hover:underline" onClick={() => onSelectHour(t.hour)}>
                  {formatHourRange(t.hour)}
                </button>
              </th>
              <td className="px-3 py-1.5 text-right">{t.gridAvailable ? 'up' : 'outage'}</td>
              {[
                t.grid.importKw,
                t.solar.usedKw,
                t.solar.curtailedKw,
                t.battery.chargeKw,
                t.battery.dischargeKw,
                t.battery.socEndKwh,
                t.critical.servedKw,
                t.critical.unservedKw,
                t.flexible.servedKw,
                t.flexible.unservedKw,
                t.ev.chargeKw,
              ].map((value, index) => (
                <td key={index} className={cn('whitespace-nowrap px-3 py-1.5 text-right tabular', !t.gridAvailable ? '' : 'text-fg-muted')}>
                  {n(value)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
