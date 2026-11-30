import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import type { OptimizationRunResponse, PresetSummary } from '../../api/types'
import { DeltaBadge, Panel, ResilienceStatusPill } from '../../design'
import { formatEnergy, formatNumber, formatPercent } from '../../domain/format'
import { compareValues, presetFacts } from '../../domain/resilience'
import { DisruptionTimeline } from '../resilience/DisruptionTimeline'
import { outcomeSentence } from '../resilience/model'

interface ResilienceSnapshotProps {
  run: OptimizationRunResponse
  preset: PresetSummary | undefined
  /** The shared query string for the Resilience Center link; null when it cannot show this run. */
  search: string | null
}

/** The selected scenario's load-service result, from the same run the rest of the page shows. */
export function ResilienceSnapshot({ run, preset, search }: ResilienceSnapshotProps) {
  const b = run.resilience.baseline
  const o = run.resilience.optimized
  const served = compareValues(b.critical_load_served_percentage, o.critical_load_served_percentage, 'higher')
  const facts = preset ? presetFacts(preset) : null
  const unserved = run.improvement.unserved_critical_energy_kwh

  return (
    <Panel
      title="Blackout protection"
      description="Do labs, servers and safety systems keep their power in this scenario?"
      actions={<ResilienceStatusPill status={o.resilience_status} />}
      className="flex flex-col"
      bodyClassName="flex flex-1 flex-col"
    >
      <p className="text-sm leading-relaxed text-fg">{outcomeSentence(run)}</p>

      <dl className="mt-4 grid grid-cols-1 gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <div className="bg-surface-900 px-4 py-3">
          <dt className="text-xs text-fg-muted">Essential power kept on</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="text-2xl font-semibold text-fg tabular">{formatPercent(o.critical_load_served_percentage)}</span>
            {served.delta !== null && served.verdict !== 'neutral' && (
              <DeltaBadge
                display="absolute"
                formatAbsolute={(v) => `${formatNumber(v, 1)} pts`}
                comparison={{ baseline: served.baseline ?? 0, absolute_change: served.delta, verdict: served.verdict }}
              />
            )}
          </dd>
          <dd className="mt-1 text-xs text-fg-subtle tabular">Without GridWise: {formatPercent(b.critical_load_served_percentage)}</dd>
        </div>
        <div className="bg-surface-900 px-4 py-3">
          <dt className="text-xs text-fg-muted">Essential power lost</dt>
          <dd className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="text-2xl font-semibold text-fg tabular">{formatEnergy(o.unserved_critical_energy_kwh)}</span>
            <DeltaBadge comparison={unserved} formatAbsolute={(v) => formatEnergy(v)} />
          </dd>
          <dd className="mt-1 text-xs text-fg-subtle tabular">Without GridWise: {formatEnergy(b.unserved_critical_energy_kwh)}</dd>
        </div>
      </dl>

      <div className="mt-4 space-y-3">
        {facts && (
          <p className="text-xs">
            <span className={preset && preset.outage_hours.length > 0 ? 'text-danger' : 'text-fg-muted'}>{facts.outage}</span>
            <span className="text-fg-subtle"> · </span>
            <span className={facts.solar === 'Normal sunshine' ? 'text-fg-muted' : 'text-warning'}>{facts.solar}</span>
          </p>
        )}
        <DisruptionTimeline scenario={run.scenario} />
      </div>

      {search !== null && (
      <div className="mt-auto pt-4">
        <Link
          to={`/resilience${search}`}
          className="touch-target inline-flex items-center gap-1.5 rounded-control border border-line-strong px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
        >
          Open in Resilience Center
          <ArrowUpRight aria-hidden size={14} />
        </Link>
      </div>
      )}
    </Panel>
  )
}
