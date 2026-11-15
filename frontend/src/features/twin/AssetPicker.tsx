import { usePaint } from '../campus/campusTheme'
import { cn } from '../../design'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatPower } from '../../domain/format'
import type { TwinHour, TwinNodeId } from '../../domain/twin'
import { cardModel, NODE_TITLES } from './cards'

const ORDER: TwinNodeId[] = ['grid', 'solar', 'battery', 'bus', 'critical', 'flexible', 'ev']
const DOT: Record<TwinNodeId, string> = { ...ENERGY_COLORS, bus: 'var(--color-energy-critical)' }

/** Every asset with its value this hour; picks what the inspector shows (the tags on phones). */
export function AssetPicker({ data, selected, onSelect }: { data: TwinHour; selected: TwinNodeId; onSelect: (id: TwinNodeId) => void }) {
  const paint = usePaint()
  return (
    <div className="mt-6 border-t border-line pt-4 lg:mt-0 lg:border-t-0 lg:pt-0 2xl:mt-6 2xl:border-t 2xl:pt-4">
      <p className="text-xs text-fg-subtle">Assets this hour</p>
      <ul className="mt-2 grid grid-cols-2 gap-1.5">
        {ORDER.map((id) => {
          const value = id === 'bus' ? formatPower(data.bus.supplyKw) : cardModel(id, data, true).value
          const on = id === selected
          return (
            <li key={id}>
              <button
                type="button"
                aria-pressed={on}
                aria-label={`Inspect ${NODE_TITLES[id]}, ${value}`}
                onClick={() => onSelect(id)}
                className={cn(
                  'touch-target flex w-full items-center justify-between gap-2 rounded-control border px-2.5 py-1.5 text-left text-xs transition-colors',
                  on ? 'border-accent/50 bg-accent/10 text-fg' : 'border-line text-fg-muted hover:border-line-strong hover:text-fg',
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: paint(DOT[id]) }} />
                  <span>{NODE_TITLES[id]}</span>
                </span>
                <span className="shrink-0 font-medium tabular text-fg">{value}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
