import type { ReactNode } from 'react'

interface PageHeaderProps {
  title: string
  description: ReactNode
  context?: ReactNode
  actions?: ReactNode
}

/** Title, one line of purpose, optional context chip and page-level actions. */
export function PageHeader({ title, description, context, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {context && <div className="mb-2">{context}</div>}
        <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.015em] text-fg sm:text-[30px]">
          {title}
        </h1>
        <p className="mt-2 text-[15px] leading-relaxed text-fg-muted">{description}</p>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
