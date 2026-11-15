import type { OptimizationRunResponse } from '../../api/types'
import { DeltaBadge, KpiStrip, KpiTile, ResilienceStatusPill } from '../../design'
import { formatEnergy, formatNumber, formatPercent } from '../../domain/format'
import { compareValues } from '../../domain/resilience'
import { outcomeSentence } from './model'

const pp = (value: number) => `${formatNumber(value, 1)} pp`
const kwh = (value: number) => formatEnergy(value)

export function ResilienceOverview({ run }: { run: OptimizationRunResponse }) {
  const b = run.resilience.baseline
  const o = run.resilience.optimized
  const i = run.improvement

  const critical = compareValues(b.critical_load_served_percentage, o.critical_load_served_percentage, 'higher')
  const total = compareValues(b.total_load_served_percentage, o.total_load_served_percentage, 'higher')

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-panel border border-line bg-surface-900 px-5 py-4 sm:flex-row sm:items-center">
        {/* The same status can hide very different outcomes, so each carries its critical share. */}
        <dl className="grid shrink-0 grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-1.5">
          <dt className="text-xs text-fg-subtle">Optimized</dt>
          <dd>
            <ResilienceStatusPill status={o.resilience_status} />
          </dd>
          <dd className="text-xs font-semibold text-fg tabular">{formatPercent(o.critical_load_served_percentage)} critical served</dd>
          <dt className="text-xs text-fg-subtle">Baseline</dt>
          <dd>
            <ResilienceStatusPill status={b.resilience_status} />
          </dd>
          <dd className="text-xs text-fg-muted tabular">{formatPercent(b.critical_load_served_percentage)} critical served</dd>
        </dl>
        <p className="text-sm leading-relaxed text-fg sm:border-l sm:border-line sm:pl-4">{outcomeSentence(run)}</p>
      </div>

      <KpiStrip columns={6}>
        <KpiTile
          label="Critical load served"
          value={formatPercent(o.critical_load_served_percentage)}
          delta={
            critical.verdict !== 'neutral' && critical.delta !== null ? (
              <DeltaBadge
                display="absolute"
                formatAbsolute={pp}
                comparison={{ baseline: critical.baseline ?? 0, absolute_change: critical.delta, verdict: critical.verdict }}
              />
            ) : null
          }
          caption={`Baseline ${formatPercent(b.critical_load_served_percentage)}`}
        />
        <KpiTile
          label="Total load served"
          value={formatPercent(o.total_load_served_percentage)}
          delta={
            total.verdict !== 'neutral' && total.delta !== null ? (
              <DeltaBadge
                display="absolute"
                formatAbsolute={pp}
                comparison={{ baseline: total.baseline ?? 0, absolute_change: total.delta, verdict: total.verdict }}
              />
            ) : null
          }
          caption={`Baseline ${formatPercent(b.total_load_served_percentage)}`}
        />
        <KpiTile
          label="Critical energy unserved"
          value={formatNumber(o.unserved_critical_energy_kwh, 1)}
          unit="kWh"
          delta={<DeltaBadge comparison={i.unserved_critical_energy_kwh} formatAbsolute={kwh} />}
          caption={`Baseline ${formatEnergy(b.unserved_critical_energy_kwh)}`}
        />
        <KpiTile
          label="Flexible energy unserved"
          value={formatNumber(o.unserved_flexible_energy_kwh, 1)}
          unit="kWh"
          delta={<DeltaBadge comparison={i.unserved_flexible_energy_kwh} formatAbsolute={kwh} />}
          caption={`Baseline ${formatEnergy(b.unserved_flexible_energy_kwh)}`}
        />
        <KpiTile
          label="EV shortfall"
          value={formatNumber(o.ev_unserved_energy_kwh, 1)}
          unit="kWh"
          delta={<DeltaBadge comparison={i.ev_unserved_energy_kwh} formatAbsolute={kwh} />}
          caption={`Baseline ${formatEnergy(b.ev_unserved_energy_kwh)}`}
        />
        <KpiTile
          label="Battery at end of day"
          value={formatNumber(o.battery_final_soc_kwh, 1)}
          unit="kWh"
          caption={`Baseline ${formatEnergy(b.battery_final_soc_kwh)}. Shown without a verdict: more stored energy is not better in itself.`}
        />
      </KpiStrip>
    </div>
  )
}
