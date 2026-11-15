import { usePaint } from '../campus/campusTheme'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatPower } from '../../domain/format'

const LEGEND = [
  { label: 'Grid', color: ENERGY_COLORS.grid },
  { label: 'Solar', color: ENERGY_COLORS.solar },
  { label: 'Battery', color: ENERGY_COLORS.battery },
  { label: 'EV charging', color: ENERGY_COLORS.ev },
  { label: 'Critical load', color: ENERGY_COLORS.critical },
  { label: 'Flexible load', color: ENERGY_COLORS.flexible },
]

/**
 * What the twin's colours, lines and bars mean. `detail` adds the sentence on line widths and
 * card bars; the Command Center hero shows the compact form.
 */
export function TwinLegend({ maxKw, detail = true, mode = 'map' }: { maxKw: number; detail?: boolean; mode?: 'map' | '3d' }) {
  const paint = usePaint()
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
        {LEGEND.map((item) => (
          <li key={item.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="h-[3px] w-4 rounded-full"
              style={{ backgroundColor: paint(item.color) }}
            />
            {item.label}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="6">
            <line x1="1" y1="3" x2="17" y2="3" stroke="rgba(169,156,148,0.5)" strokeWidth="1.5" strokeDasharray="3 4" />
          </svg>
          No flow
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="8">
            <line x1="1" y1="4" x2="6" y2="4" stroke={paint('#ff5468')} strokeWidth="2" />
            <path d="M8,1 L12,7 M12,1 L8,7" stroke={paint('#ff5468')} strokeWidth="1.6" />
            <line x1="14" y1="4" x2="18" y2="4" stroke={paint('#ff5468')} strokeWidth="2" />
          </svg>
          Grid disconnected
        </li>
      </ul>
      {mode === '3d' ? (
        <p className="text-[11px] text-fg-subtle">
          Cables thicken with power and their pulses travel the way energy flows, faster as power rises; the widest cable in this run
          carries {formatPower(maxKw, 0)}. Windows dim with the share of a building group’s load not served; the violet strip on each
          battery container is its stored energy; amber panels are curtailed solar; cars appear while the EV fleet is plugged in.
        </p>
      ) : (
        <p className="text-[11px] text-fg-subtle">
          Cable width is proportional to power, and dashes move faster as power rises; the widest cable in this run is{' '}
          {formatPower(maxKw, 0)}. Arrows and dashes point the way energy flows.
          {detail &&
            ' Dark windows show the share of a building group’s load not served; the battery ladder shows stored energy; hatched panels are curtailed solar; cars appear while the EV fleet is plugged in.'}
        </p>
      )}
    </div>
  )
}
