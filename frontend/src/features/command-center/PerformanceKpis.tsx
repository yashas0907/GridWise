import type { OptimizationRunResponse } from '../../api/types'
import { AssumptionBadge, cn, DeltaBadge, KpiStrip, KpiTile } from '../../design'
import { performanceKpis } from '../../domain/performance'

/**
 * The five headline numbers of the optimized schedule, each against the baseline. Colours
 * come from the backend's verdicts; battery cycles get none, because more cycling is neither
 * good nor bad in itself.
 */
export function PerformanceKpis({ run }: { run: OptimizationRunResponse }) {
  const kpis = performanceKpis(run)
  return (
    <section aria-label="Energy performance indicators">
      <KpiStrip columns={5}>
        {kpis.map((kpi, index) => (
          <KpiTile
            key={kpi.key}
            label={kpi.label}
            value={kpi.value}
            unit={kpi.unit}
            className={cn(index === 0 && 'sm:col-span-2 xl:col-span-1')}
            delta={
              kpi.comparison ? (
                <DeltaBadge comparison={kpi.comparison} display={kpi.display} formatAbsolute={kpi.formatAbsolute} />
              ) : kpi.neutralChange ? (
                <span className="rounded-full bg-surface-700 px-2 py-0.5 text-xs font-medium text-fg-muted tabular">{kpi.neutralChange}</span>
              ) : null
            }
            assumption={kpi.assumption && <AssumptionBadge title={kpi.assumption.title} description={kpi.assumption.description} align={index > 2 ? 'end' : 'start'} />}
            caption={
              <>
                <span className="block tabular">Baseline {kpi.baseline ?? '—'}</span>
                {kpi.note && (
                  <span className={cn('mt-1.5 block leading-relaxed', kpi.note.tone === 'caution' ? 'text-warning' : 'text-fg-subtle')}>
                    {kpi.note.text}
                  </span>
                )}
              </>
            }
          />
        ))}
      </KpiStrip>
      <p className="mt-2 text-xs text-fg-subtle">
        Optimized schedule against the rule-based baseline, for the whole simulated day. Badges are green when the optimized value is
        better, red when it is worse.
      </p>
    </section>
  )
}
