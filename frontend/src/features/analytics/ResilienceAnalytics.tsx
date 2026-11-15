import type { OptimizationRunResponse } from '../../api/types'
import { Panel, ResilienceStatusPill } from '../../design'
import { ENERGY_COLORS } from '../../domain/energy'
import { tradeOffNotes, type ScheduleView } from '../../domain/resilience'
import { DisruptionTimeline } from '../resilience/DisruptionTimeline'
import { LoadServiceTable } from '../resilience/LoadServiceChart'
import { LOAD_SERIES, outcomeSentence } from '../resilience/model'
import { ChartSlot, MoreDetail, PairTable } from './AnalyticsParts'
import { resilienceRows } from './analyticsModel'

/** How well each schedule protects load, and what it trades to do so. */
export function ResilienceAnalytics({ run, view, hour, onHour }: { run: OptimizationRunResponse; view: ScheduleView; hour: number; onHour: (hour: number) => void }) {
  const notes = tradeOffNotes(run)
  const shedding = run.scenario.resilience.allow_load_shedding
  return (
    <div className="space-y-4">
      <div className="rounded-panel border border-line bg-surface-900 p-4">
        <div className="flex flex-wrap items-center gap-3 text-xs text-fg-subtle">
          <span className="inline-flex items-center gap-2">
            Baseline <ResilienceStatusPill status={run.resilience.baseline.resilience_status} />
          </span>
          <span className="inline-flex items-center gap-2">
            Optimized <ResilienceStatusPill status={run.resilience.optimized.resilience_status} />
          </span>
          {!shedding && <span>Load shedding is not allowed in this scenario.</span>}
        </div>
        <p className="mt-3 text-sm leading-relaxed text-fg">{outcomeSentence(run)}</p>
        {notes.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-relaxed text-fg-muted" aria-label="Trade-offs">
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </div>

      <Panel title="Load service, baseline against optimized" description="Every resilience figure the backend reports for this scenario. Higher is better for served shares; lower is better for unserved energy.">
        <PairTable rows={resilienceRows(run)} caption="Resilience, baseline against optimized" />
      </Panel>

      <MoreDetail label="Hour by hour: load service, battery and the disruption timeline (the same views as the Resilience Center)">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Panel title={`Hourly load service, ${view}`} description="Served and unserved load each hour. Outage hours are shaded.">
          <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
            {LOAD_SERIES.map((series) => (
              <li key={series.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-[2px]" style={{ backgroundColor: series.color, opacity: series.opacity }} />
                {series.label}
              </li>
            ))}
          </ul>
          <ChartSlot kind="loadService" run={run} view={view} hour={hour} onHour={onHour} label={`Hourly load service, ${view} schedule. A table version follows for screen readers.`} />
          <LoadServiceTable run={run} view={view} />
        </Panel>
        <Panel title={`Battery state of charge, ${view}`} description="Stored energy against the battery’s limits, with charging, discharging and grid import.">
          <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ backgroundColor: ENERGY_COLORS.battery }} /> Stored energy, kWh (left)
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden className="size-2.5 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.battery, opacity: 0.6 }} /> Discharging up / charging down, kW
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ backgroundColor: ENERGY_COLORS.grid }} /> Grid import, kW
            </li>
          </ul>
          <ChartSlot kind="battery" run={run} view={view} hour={hour} onHour={onHour} label={`Battery state of charge, ${view} schedule. The hourly data table in Energy performance has every value.`} />
        </Panel>
      </div>

      <Panel title="Grid and solar disruption" description="The scenario’s outage hours and solar reductions, from its inputs.">
        <DisruptionTimeline scenario={run.scenario} />
      </Panel>
      </MoreDetail>
    </div>
  )
}
