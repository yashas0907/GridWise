import type { CampusScenario } from '../../api/types'
import { cn } from '../../design'
import { formatHour, formatHourRange } from '../../domain/format'
import { outageFlags, solarReducedFlags } from '../../domain/resilience'

const TICKS = [0, 6, 12, 18, 24]

/**
 * The day as 24 cells: red where the grid is down, amber where solar is below forecast,
 * read from the scenario the backend returned for this preset.
 */
export function DisruptionTimeline({ scenario }: { scenario: CampusScenario }) {
  const outage = outageFlags(scenario)
  const solarCut = solarReducedFlags(scenario)

  return (
    <div>
      <ol className="grid grid-cols-24 gap-0.5" aria-label="Disruptions by hour">
        {outage.map((down, hour) => {
          const reduced = solarCut[hour]
          const multiplier = scenario.solar_multiplier[hour]
          const label = [
            formatHourRange(hour),
            down ? 'grid outage' : 'grid available',
            reduced ? `solar at ${Math.round(multiplier * 100)}% of forecast` : null,
          ]
            .filter(Boolean)
            .join(', ')
          return (
            <li
              key={hour}
              aria-label={label}
              title={label}
              className={cn(
                'relative h-7 overflow-hidden rounded-[3px]',
                down ? 'bg-danger/80' : 'bg-surface-700',
              )}
            >
              {reduced && (
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-1.5 bg-energy-solar/80"
                />
              )}
            </li>
          )
        })}
      </ol>
      <div aria-hidden className="mt-1.5 flex justify-between text-[11px] text-fg-subtle tabular">
        {TICKS.map((tick) => (
          <span key={tick}>{formatHour(tick)}</span>
        ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-fg-muted" aria-label="Timeline legend">
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3.5 rounded-[2px] bg-danger/80" />
          Grid outage
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="h-3 w-3.5 rounded-[2px] bg-surface-700" />
          Grid available
        </li>
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden className="relative h-3 w-3.5 overflow-hidden rounded-[2px] bg-surface-700">
            <span className="absolute inset-x-0 bottom-0 h-1 bg-energy-solar/80" />
          </span>
          Solar below forecast
        </li>
      </ul>
    </div>
  )
}
