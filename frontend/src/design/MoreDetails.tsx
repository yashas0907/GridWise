import { ChevronDown } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * Everything a first-time visitor does not need, one click away. Each workspace leads with
 * its few essential pieces and keeps the deeper charts and tables in here, closed by default.
 */
export function MoreDetails({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <details className="group rounded-panel border border-line bg-surface-900/60">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-panel px-5 py-3 hover:bg-surface-800/60 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-fg">{title}</span>
          {hint && <span className="mt-0.5 block text-sm text-fg-muted">{hint}</span>}
        </span>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-xs font-medium text-fg">
          <span className="group-open:hidden">Show</span>
          <span className="hidden group-open:inline">Hide</span>
          <ChevronDown aria-hidden size={14} className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="space-y-5 border-t border-line p-4 sm:p-5">{children}</div>
    </details>
  )
}
