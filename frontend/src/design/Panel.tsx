import type { ReactNode } from 'react'
import { cn } from './cn'

interface PanelProps {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children?: ReactNode
  className?: string
  bodyClassName?: string
  /** "hero" gets the larger radius and slightly brighter surface reserved for the main view. */
  variant?: 'default' | 'hero'
  headingLevel?: 2 | 3
}

/** The basic surface. Hierarchy comes from radius and surface, not from shadows. */
export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
  variant = 'default',
  headingLevel = 2,
}: PanelProps) {
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const hasHeader = Boolean(title || description || actions)
  return (
    <section
      className={cn(
        'min-w-0 border border-line bg-surface-900 shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]',
        variant === 'hero' ? 'rounded-hero bg-surface-800/60' : 'rounded-panel',
        className,
      )}
    >
      {hasHeader && (
        <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && <Heading className="text-[15px] font-semibold text-fg">{title}</Heading>}
            {description && <p className="mt-1 max-w-prose text-sm text-fg-muted">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cn(hasHeader ? 'px-5 pb-5 pt-4' : 'p-5', bodyClassName)}>{children}</div>
    </section>
  )
}
