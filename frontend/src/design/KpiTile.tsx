import type { ReactNode } from 'react'
import { cn } from './cn'
import { Skeleton } from './feedback'

interface KpiTileProps {
  label: string
  /** Formatted value. null shows the awaiting state, never a made-up number. */
  value: string | null
  unit?: string
  /** Shown under the value: what it is compared with, or how to populate it. */
  caption?: ReactNode
  delta?: ReactNode
  assumption?: ReactNode
  loading?: boolean
  className?: string
}

/** One headline number. Designed to sit in a KpiStrip, divided by hairlines. */
export function KpiTile({ label, value, unit, caption, delta, assumption, loading, className }: KpiTileProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5 bg-surface-900 px-5 py-4', className)} aria-busy={loading || undefined}>
      <div className="flex items-center gap-2">
        <span className="text-[13px] text-fg-muted">{label}</span>
        {assumption}
      </div>
      {loading ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span
            className={cn(
              'tabular text-[28px] font-semibold leading-none tracking-tight',
              value === null ? 'text-fg-subtle' : 'text-fg',
            )}
          >
            {value ?? '—'}
          </span>
          {value !== null && unit && <span className="text-sm text-fg-muted">{unit}</span>}
          {value !== null && delta}
        </div>
      )}
      {caption && <p className="text-xs text-fg-subtle">{caption}</p>}
    </div>
  )
}

const STRIP_COLUMNS = {
  4: 'sm:grid-cols-2 xl:grid-cols-4',
  // Five tiles: give the first one two columns below xl so no row has an empty cell.
  5: 'sm:grid-cols-2 xl:grid-cols-5',
  // Five tiles in a narrow pane: two columns from sm, the first tile spanning both.
  pane: 'sm:grid-cols-2',
  6: 'sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6',
} as const

/**
 * A row of KpiTiles inside one surface. The hairlines are the 1px gaps of the grid showing
 * the line colour behind the tiles, so they stay correct however the tiles wrap.
 */
export function KpiStrip({
  children,
  className,
  columns = 4,
}: {
  children: ReactNode
  className?: string
  columns?: keyof typeof STRIP_COLUMNS
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-px overflow-hidden rounded-panel border border-line bg-line',
        STRIP_COLUMNS[columns],
        className,
      )}
    >
      {children}
    </div>
  )
}
