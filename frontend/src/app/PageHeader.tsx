import type { ReactNode } from 'react'
import { useLocation } from 'react-router'
import { NAV_ITEMS } from './navigation'
import { StartHere } from './StartHere'

interface PageHeaderProps {
  title: string
  description: ReactNode
  context?: ReactNode
  actions?: ReactNode
}

/** Title, one line of purpose, optional context chip and page-level actions. */
export function PageHeader({ title, description, context, actions }: PageHeaderProps) {
  const { pathname } = useLocation()
  const workspace = NAV_ITEMS.find((item) => pathname.startsWith(item.path))
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {context && <div className="mb-2">{context}</div>}
        <h1 className="font-display text-[38px] font-extrabold leading-[0.98] tracking-[-0.03em] text-fg [font-stretch:82%] sm:text-[56px]">
          {title}
        </h1>
        <div className="mt-2 max-w-2xl text-[16px] leading-relaxed text-fg-muted">{description}</div>
        {workspace && <StartHere key={workspace.path} id={workspace.path} text={workspace.startHere} />}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
