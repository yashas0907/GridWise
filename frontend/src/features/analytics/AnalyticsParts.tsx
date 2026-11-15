import { lazy, Suspense, type ReactNode } from 'react'
import type { OptimizationRunResponse } from '../../api/types'
import { cn, DeltaBadge, isNegligibleChange, Skeleton } from '../../design'
import { formatNumber } from '../../domain/format'
import { compareValues, type ScheduleView } from '../../domain/resilience'
import type { AnalyticsChartKind } from './AnalyticsCharts'
import { formatUnit, type PairRow } from './analyticsModel'

const AnalyticsChart = lazy(() => import('./AnalyticsCharts'))

/** One page section: a landmark with an anchor for the section navigation. */
export function Section({ id, title, intro, children }: { id: string; title: string; intro?: ReactNode; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="analytics-section scroll-mt-32 space-y-4">
      <header className="border-b border-line pb-3">
        <h2 id={`${id}-title`} className="text-lg font-semibold text-fg">
          {title}
        </h2>
        {intro && <p className="mt-1 max-w-3xl text-sm leading-relaxed text-fg-muted">{intro}</p>}
      </header>
      {children}
    </section>
  )
}

/** A chart from the lazily loaded chart module, at a fixed height so it prints at a stable size. */
export function ChartSlot({
  kind,
  run,
  view,
  hour,
  onHour,
  height = 260,
  label,
}: {
  kind: AnalyticsChartKind
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  onHour: (hour: number) => void
  height?: number
  label: string
}) {
  return (
    <div role="img" aria-label={label} className="analytics-chart min-w-0" style={{ height: Math.max(240, height) }}>
      <Suspense fallback={<Skeleton className="h-full w-full" />}>
        <AnalyticsChart kind={kind} run={run} view={view} hour={hour} onHour={onHour} />
      </Suspense>
    </div>
  )
}

const VERDICT_TEXT = { improved: 'Better', worsened: 'Worse', unchanged: 'Same', neutral: 'No verdict' } as const

/**
 * Baseline against optimized, one row per metric. Each change has a word as well as a colour
 * ("Better", "Worse", "Same", "No verdict"), so colour is never the only signal.
 */
export function PairTable({
  rows,
  caption,
  directions,
  className,
}: {
  rows: Array<PairRow & { direction?: 'higher' | 'lower' | 'neutral' }>
  caption: string
  directions?: 'neutral'
  className?: string
}) {
  return (
    <div tabIndex={0} role="region" aria-label={`${caption}, scrollable`} className={cn('max-w-full overflow-x-auto', className)}>
      <table className="w-full text-sm" aria-label={caption}>
        <thead>
          <tr className="text-xs text-fg-subtle">
            <th scope="col" className="py-1.5 pr-3 text-left font-normal">
              Metric
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-normal">
              Baseline
            </th>
            <th scope="col" className="px-3 py-1.5 text-right font-normal">
              Optimized
            </th>
            <th scope="col" className="py-1.5 pl-3 text-right font-normal">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const direction = directions ?? row.direction ?? 'neutral'
            const change = compareValues(row.baseline, row.optimized, direction, 1e-6)
            const format = (v: number) => formatUnit(v, row.unit).replace(/^−/, '')
            const formatChange = row.unit === '%' ? (v: number) => `${formatNumber(v, 1)} pp` : format
            const comparison =
              change.delta === null || change.verdict === 'neutral'
                ? null
                : { baseline: change.baseline ?? 0, absolute_change: change.delta, verdict: change.verdict }
            const shown = comparison && isNegligibleChange(comparison, 'absolute', formatChange) ? 'unchanged' : change.verdict
            return (
              <tr key={row.label} className="border-t border-line">
                <th scope="row" className="py-2 pr-3 text-left font-normal text-fg-muted">
                  {row.label}
                  <span className="block font-mono text-[10.5px] text-fg-subtle">{row.source}</span>
                </th>
                <td className="whitespace-nowrap px-3 py-2 text-right text-fg-muted tabular">{formatUnit(row.baseline, row.unit)}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right text-fg tabular">{formatUnit(row.optimized, row.unit)}</td>
                <td className="whitespace-nowrap py-2 pl-3 text-right">
                  {change.delta === null ? (
                    <span className="text-xs text-fg-subtle">—</span>
                  ) : change.verdict === 'neutral' ? (
                    <span className="text-xs text-fg-muted tabular">
                      {Math.abs(change.delta) < 1e-6 ? 'Same' : `${change.delta > 0 ? '+' : '−'}${format(Math.abs(change.delta))}`} · {VERDICT_TEXT.neutral}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      {comparison && <DeltaBadge comparison={comparison} display="absolute" formatAbsolute={formatChange} />}
                      {shown !== 'unchanged' && <span className="text-[11px] text-fg-subtle">{VERDICT_TEXT[shown]}</span>}
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Secondary detail stays one click away, so each section leads with the chart that answers it. */
export function MoreDetail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group rounded-panel border border-line bg-surface-900 print:border-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-5 text-sm font-medium text-fg hover:text-accent [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-fg-subtle transition-transform group-open:rotate-90">›</span>
        {label}
      </summary>
      <div className="space-y-4 px-5 pb-5">{children}</div>
    </details>
  )
}
