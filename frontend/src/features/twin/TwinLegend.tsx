import { ENERGY_COLORS } from '../../domain/energy'
import { formatPower } from '../../domain/format'

const LEGEND = [
  { label: 'Grid', color: ENERGY_COLORS.grid },
  { label: 'Solar', color: ENERGY_COLORS.solar },
  { label: 'Battery', color: ENERGY_COLORS.battery },
  { label: 'EV charging', color: ENERGY_COLORS.ev },
  { label: 'Critical load', color: ENERGY_COLORS.critical },
  { label: 'Flexible load', color: ENERGY_COLORS.flexible },
  { label: 'Critical unserved', color: ENERGY_COLORS.unservedCritical, bar: true },
  { label: 'Flexible unserved', color: ENERGY_COLORS.unservedFlexible, bar: true },
]

/**
 * What the twin's colours, lines and bars mean. `detail` adds the sentence on line widths and
 * card bars; the Command Center hero shows the compact form.
 */
export function TwinLegend({ maxKw, detail = true }: { maxKw: number; detail?: boolean }) {
  return (
    <div className="space-y-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
        {LEGEND.map((item) => (
          <li key={item.label} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className={item.bar ? 'h-1.5 w-3.5 rounded-[2px]' : 'h-[3px] w-4 rounded-full'}
              style={{ backgroundColor: item.color }}
            />
            {item.label}
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="6">
            <line x1="1" y1="3" x2="17" y2="3" stroke="rgba(148,163,184,0.5)" strokeWidth="1.5" strokeDasharray="3 4" />
          </svg>
          No flow
        </li>
        <li className="inline-flex items-center gap-1.5">
          <svg aria-hidden width="18" height="8">
            <line x1="1" y1="4" x2="6" y2="4" stroke="#f87171" strokeWidth="2" />
            <path d="M8,1 L12,7 M12,1 L8,7" stroke="#f87171" strokeWidth="1.6" />
            <line x1="14" y1="4" x2="18" y2="4" stroke="#f87171" strokeWidth="2" />
          </svg>
          Grid disconnected
        </li>
      </ul>
      <p className="text-[11px] text-fg-subtle">
        Line width is proportional to power; the widest line in this run is {formatPower(maxKw, 0)}. Arrows and moving dashes point the
        way energy flows.
        {detail &&
          ' Bars on each card show served against unserved load, stored energy against its limits, and EV energy delivered so far.'}
      </p>
    </div>
  )
}
