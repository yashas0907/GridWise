import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import { NAV_ITEMS } from '../../app/navigation'
import { cn, Panel, StatusPill } from '../../design'

/** Workspaces that read the shared ?preset&view&hour context. */
const CONTEXT_PATHS = new Set(['/twin', '/resilience'])

/**
 * Every workspace from the navigation, with what it is for. The Twin and Resilience Center
 * open on the same scenario, schedule and hour; planned workspaces say so.
 */
export function WorkspaceLinks({ search }: { search: string }) {
  return (
    <Panel title="Workspaces" description="Go deeper into the same scenario.">
      <nav aria-label="Workspaces">
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1">
          {NAV_ITEMS.map((item) => {
            const here = item.path === '/'
            const Icon = item.icon
            const content = (
              <>
                <span
                  aria-hidden
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-control border',
                    here ? 'border-cyan/50 bg-cyan/10 text-cyan' : 'border-line bg-surface-800 text-fg-muted',
                  )}
                >
                  <Icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                    {item.label}
                    {here && <span className="text-xs font-normal text-cyan">You are here</span>}
                    {item.planned && <StatusPill tone="neutral">Planned</StatusPill>}
                  </span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-fg-subtle">{item.summary}</span>
                </span>
                {!here && <ArrowUpRight aria-hidden size={15} className="mt-1 shrink-0 text-fg-subtle group-hover:text-fg" />}
              </>
            )
            const className = 'group flex items-start gap-3 rounded-panel border px-3 py-3 transition-colors'
            return (
              <li key={item.path}>
                <Link
                  to={CONTEXT_PATHS.has(item.path) ? `${item.path}${search}` : item.path}
                  aria-current={here ? 'page' : undefined}
                  className={cn(className, here ? 'border-cyan/30 bg-surface-800/60' : 'border-line hover:border-line-strong hover:bg-surface-800/60')}
                >
                  {content}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>
    </Panel>
  )
}
