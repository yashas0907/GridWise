import type { OptimizationRunResponse } from '../../api/types'
import { AssumptionBadge, cn, DeltaBadge, KpiStrip, KpiTile } from '../../design'
import { performanceKpis } from '../../domain/performance'

/** The two numbers that answer "what changed": the bill and the grid peak. */
const LEAD = new Set(['bill', 'peak'])

/**
 * The five headline numbers of the optimized schedule, each against the baseline. Colours
 * come from the backend's verdicts; battery cycles get none, because more cycling is neither
 * good nor bad in itself.
 */
export function PerformanceKpis({ run, layout = 'page' }: { run: OptimizationRunResponse; layout?: 'page' | 'pane' }) {
  const kpis = performanceKpis(run)
  // A baseline that breaks a constraint is not a fair reference: say so on every comparison.
  const invalidReference = !run.baseline_feasible
  return (
    <section aria-label="Energy performance indicators">
      <KpiStrip columns={layout === 'pane' ? 'lead-pane' : 'lead'}>
        {kpis.map((kpi, index) => (
          <KpiTile
            key={kpi.key}
            label={kpi.label}
            value={kpi.value}
            unit={kpi.unit}
            meter={kpi.comparison ? { baseline: kpi.comparison.baseline, optimized: kpi.comparison.baseline + kpi.comparison.absolute_change } : null}
            size={LEAD.has(kpi.key) ? 'lead' : 'compact'}
            className={LEAD.has(kpi.key) ? 'sm:col-span-3 xl:col-span-1' : 'sm:col-span-2 xl:col-span-1'}
            delta={
              kpi.comparison ? (
                <DeltaBadge comparison={kpi.comparison} display={kpi.display} formatAbsolute={kpi.formatAbsolute} />
              ) : kpi.neutralChange ? (
                <span className="text-xs font-medium text-fg-muted tabular">{kpi.neutralChange}</span>
              ) : null
            }
            assumption={kpi.assumption && <AssumptionBadge title={kpi.assumption.title} description={kpi.assumption.description} align={index > 2 ? 'end' : 'start'} />}
            caption={
              <>
                <span className="block tabular">Baseline {kpi.baseline ?? '—'}</span>
                {invalidReference && (
                  <span className="mt-1.5 block text-warning">Against an infeasible baseline: not a saving.</span>
                )}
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
        The whole simulated day. Upper bar: optimized plan. Lower grey bar: the simple rule-based baseline for the same scenario, on
        the same scale. A green change is better, a red one worse.
      </p>
    </section>
  )
}
