import type { OptimizationRunResponse } from '../../api/types'
import { AssumptionBadge, cn } from '../../design'
import { tradeOffNotes } from '../../domain/resilience'
import { comparisonRows, type RowVerdict } from './model'

const VERDICT_TEXT: Record<RowVerdict, string> = {
  improved: 'Better',
  worsened: 'Worse',
  unchanged: 'Same',
  neutral: 'No verdict',
}

const VERDICT_CLASS: Record<RowVerdict, string> = {
  improved: 'text-emerald',
  worsened: 'text-danger',
  unchanged: 'text-fg-muted',
  neutral: 'text-fg-subtle',
}

export function ComparisonTable({ run }: { run: OptimizationRunResponse }) {
  const rows = comparisonRows(run)
  const notes = tradeOffNotes(run)
  return (
    <div className="space-y-5">
      <div tabIndex={0} role="region" aria-label="Baseline against optimized, scrollable" className="-mx-1 overflow-x-auto px-1">
        <table aria-label="Baseline against optimized" className="w-full min-w-[460px] text-sm">
          <thead>
            <tr className="text-xs text-fg-subtle">
              <th scope="col" className="pb-2 text-left font-normal">Metric</th>
              <th scope="col" className="pb-2 text-right font-normal">Baseline</th>
              <th scope="col" className="pb-2 text-right font-normal">Optimized</th>
              <th scope="col" className="pb-2 text-right font-normal">Change</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row.label} className="align-top">
                <th scope="row" className="py-2 pr-3 text-left font-normal">
                  <span className="inline-flex flex-wrap items-center gap-2 text-fg">
                    {row.label}
                    {row.assumption && <AssumptionBadge title={row.assumption.title} description={row.assumption.description} />}
                  </span>
                  {row.note && <span className="mt-0.5 block text-xs text-fg-subtle">{row.note}</span>}
                </th>
                <td className="whitespace-nowrap py-2 pl-3 text-right text-fg-muted tabular">{row.baseline}</td>
                <td className="whitespace-nowrap py-2 pl-3 text-right text-fg tabular">{row.optimized}</td>
                <td className="whitespace-nowrap py-2 pl-3 text-right tabular">
                  <span className="block text-fg-muted">{row.change}</span>
                  <span className={cn('block text-xs font-medium', VERDICT_CLASS[row.verdict])}>{VERDICT_TEXT[row.verdict]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div>
        <p className="text-sm font-medium text-fg">What changed</p>
        <ul className="mt-2 space-y-1.5 text-sm leading-relaxed text-fg-muted">
          {notes.map((note) => (
            <li key={note} className="flex gap-2">
              <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" />
              {note}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
