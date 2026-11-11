import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { Panel, StatusPill } from '../../design'

export interface PlannedCapability {
  icon: LucideIcon
  title: string
  description: string
  /** The backend endpoint that already provides the data. */
  source: string
}

interface PlannedWorkspaceProps {
  path: string
  phase: string
  capabilities: PlannedCapability[]
  /** Real data that is already available for this area. */
  children?: ReactNode
}

/**
 * The page for a workspace that is designed but not built yet. It says what will be here and
 * which endpoint feeds it, and never shows invented results.
 */
export function PlannedWorkspace({ path, phase, capabilities, children }: PlannedWorkspaceProps) {
  const item = NAV_ITEMS.find((nav) => nav.path === path)
  return (
    <>
      <PageHeader
        title={item?.label ?? 'Workspace'}
        description={item?.summary}
        context={<StatusPill tone="neutral">Arrives in {phase}</StatusPill>}
      />
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel
          title="What this workspace will show"
          description="The data behind each view already comes from the GridWise backend."
          className={children ? undefined : 'xl:col-span-2'}
        >
          <ul className="divide-y divide-line">
            {capabilities.map(({ icon: Icon, title, description, source }) => (
              <li key={title} className="flex gap-4 py-4 first:pt-1 last:pb-1">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-surface-800 text-fg-muted">
                  <Icon aria-hidden size={16} />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-fg">{title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg-muted">{description}</p>
                  <p className="mt-2 text-xs text-fg-subtle">
                    Data from <code className="font-mono text-fg-muted">{source}</code>
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        {children}
      </div>
    </>
  )
}
