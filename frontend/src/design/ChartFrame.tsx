import type { ReactNode } from 'react'
import { cn } from './cn'
import { EmptyState, ErrorPanel, Skeleton } from './feedback'

export interface LegendItem {
  label: string
  color: string
  /** "line" for a series drawn as a line, "area" for filled series, "band" for highlighted hours. */
  shape?: 'line' | 'area' | 'band'
}

interface ChartFrameProps {
  title: string
  description?: ReactNode
  legend?: LegendItem[]
  actions?: ReactNode
  /** Height of the plotting area in px (the chart itself should fill it). */
  height?: number
  loading?: boolean
  error?: unknown
  onRetry?: () => void
  empty?: { title: string; description?: ReactNode; action?: ReactNode } | null
  footer?: ReactNode
  className?: string
  variant?: 'default' | 'hero'
  children?: ReactNode
}

function LegendSwatch({ item }: { item: LegendItem }) {
  const shape = item.shape ?? 'area'
  if (shape === 'line') {
    return <span aria-hidden className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: item.color }} />
  }
  if (shape === 'band') {
    return (
      <span
        aria-hidden
        className="h-3 w-3.5 rounded-[2px] border"
        style={{ borderColor: item.color, backgroundColor: `color-mix(in srgb, ${item.color} 14%, transparent)` }}
      />
    )
  }
  return <span aria-hidden className="size-2.5 rounded-[2px]" style={{ backgroundColor: item.color }} />
}

/**
 * The frame every chart lives in: title, legend, actions, and one consistent treatment for
 * loading, error and empty states, so no chart ever renders invented data.
 */
export function ChartFrame({
  title,
  description,
  legend,
  actions,
  height = 260,
  loading,
  error,
  onRetry,
  empty,
  footer,
  className,
  variant = 'default',
  children,
}: ChartFrameProps) {
  let body: ReactNode = children
  if (error) body = <ErrorPanel error={error} onRetry={onRetry} />
  else if (loading) body = <Skeleton className="h-full w-full" />
  else if (empty) body = <EmptyState {...empty} />

  return (
    <figure
      className={cn(
        'm-0 min-w-0 border border-line bg-surface-900',
        variant === 'hero' ? 'rounded-hero' : 'rounded-panel',
        className,
      )}
      aria-busy={loading || undefined}
    >
      <figcaption className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <span className="block font-display text-[18px] font-semibold leading-snug text-fg">{title}</span>
          {description && <span className="mt-1 block max-w-prose text-sm text-fg-muted">{description}</span>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </figcaption>
      {legend && legend.length > 0 && !error && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 px-5 pt-3 text-xs text-fg-muted" aria-label="Legend">
          {legend.map((item) => (
            <li key={item.label} className="inline-flex items-center gap-1.5">
              <LegendSwatch item={item} />
              {item.label}
            </li>
          ))}
        </ul>
      )}
      <div className="px-3 pb-3 pt-2 sm:px-4" style={error || empty ? undefined : { height }}>
        {body}
      </div>
      {footer && <div className="border-t border-line px-5 py-3">{footer}</div>}
    </figure>
  )
}
