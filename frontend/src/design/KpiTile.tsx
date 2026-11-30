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
  /** An analog indicator under the number: baseline against optimized on one scale. */
  meter?: { baseline: number; optimized: number } | null
  loading?: boolean
  /** "lead" for the numbers that answer the page's question; "compact" for supporting ones. */
  size?: 'lead' | 'compact'
  className?: string
}

/** One headline number. Designed to sit in a KpiStrip, divided by hairlines. */
export function KpiTile({ label, value, unit, caption, delta, assumption, meter, loading, size = 'lead', className }: KpiTileProps) {
  return (
    <div
      className={cn('flex min-w-0 flex-col gap-1.5 bg-surface-900', size === 'lead' ? 'px-5 py-4' : 'px-4 py-3', className)}
      aria-busy={loading || undefined}
      data-size={size}
    >
      <div className="flex items-center gap-2">
        <span className={cn('font-medium text-fg-muted', size === 'lead' ? 'text-[14px]' : 'text-[13px]')}>{label}</span>
        {assumption}
      </div>
      {loading ? (
        <Skeleton className="h-8 w-28" />
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span
            className={cn(
              'tabular font-display font-bold leading-none tracking-[-0.02em] [font-stretch:88%]',
              size === 'lead' ? 'text-[36px]' : 'text-[24px]',
              value === null ? 'text-fg-subtle' : 'text-fg',
            )}
          >
            {value ?? '—'}
          </span>
          {value !== null && unit && <span className="text-sm text-fg-muted">{unit}</span>}
          {value !== null && delta}
        </div>
      )}
      {meter && !loading && <Meter {...meter} />}
      {caption && <p className="text-xs text-fg-subtle">{caption}</p>}
    </div>
  )
}

const STRIP_COLUMNS = {
  3: 'sm:grid-cols-3',
  4: 'sm:grid-cols-2 xl:grid-cols-4',
  // Five tiles: give the first one two columns below xl so no row has an empty cell.
  5: 'sm:grid-cols-2 xl:grid-cols-5',
  // Five tiles in a narrow pane: two columns from sm, the first tile spanning both.
  pane: 'sm:grid-cols-2',
  6: 'sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6',
  /* Two lead tiles over three compact ones (lead: col-span-3, compact: col-span-2). On wide
     pages all five share a row, the two leads wider. */
  lead: 'sm:grid-cols-6 xl:grid-cols-[1.5fr_1.5fr_1fr_1fr_1fr]',
  'lead-pane': 'sm:grid-cols-6',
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

/** Two bars on one scale: the optimized value (the "optimized" colour) over the baseline (grey). */
function Meter({ baseline, optimized }: { baseline: number; optimized: number }) {
  const max = Math.max(Math.abs(baseline), Math.abs(optimized)) || 1
  return (
    <div aria-hidden className="mt-1 space-y-1">
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-700">
        <div className="h-full rounded-full bg-volt transition-[width] duration-500" style={{ width: `${(100 * Math.abs(optimized)) / max}%` }} />
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-surface-700">
        <div className="h-full bg-line-strong transition-[width] duration-500" style={{ width: `${(100 * Math.abs(baseline)) / max}%` }} />
      </div>
    </div>
  )
}
