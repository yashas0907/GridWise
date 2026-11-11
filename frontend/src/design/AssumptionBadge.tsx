import { useId } from 'react'
import { cn } from './cn'

interface AssumptionBadgeProps {
  /** What is assumed, e.g. "Demand charge ₹15/kW". */
  title: string
  description: string
  /** Which edge of the badge the explanation lines up with; use "end" near the right edge. */
  align?: 'start' | 'end'
  className?: string
}

/**
 * Marks a number that depends on a modelling assumption rather than a verified fact.
 * The explanation appears on hover and on keyboard focus. While hidden it uses display:none,
 * so it never widens the page on small screens.
 */
export function AssumptionBadge({ title, description, align = 'start', className }: AssumptionBadgeProps) {
  const id = useId()
  return (
    <span className={cn('group relative inline-flex', className)}>
      <button
        type="button"
        aria-describedby={id}
        className="inline-flex items-center rounded-full border border-dashed border-line-strong px-1.5 text-[11px] font-medium text-fg-muted hover:border-fg-subtle hover:text-fg"
      >
        Assumption
      </button>
      <span
        role="tooltip"
        id={id}
        className={cn(
          'pointer-events-none absolute top-full z-30 mt-2 hidden w-64 max-w-[calc(100vw-2rem)] rounded-control border border-line-strong bg-surface-700 p-3 text-left text-xs leading-relaxed text-fg-muted shadow-lg group-hover:block group-focus-within:block',
          align === 'end' ? 'right-0' : 'left-0',
        )}
      >
        <span className="block font-medium text-fg">{title}</span>
        <span className="mt-1 block">{description}</span>
      </span>
    </span>
  )
}
