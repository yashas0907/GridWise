import { useQueryClient } from '@tanstack/react-query'
import { Play, RotateCcw } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { queryKeys, useDefaultScenario, useRun } from '../../api/queries'
import type { Assumption, CampusScenario, OptimizationRunRequest, OptimizationRunResponse } from '../../api/types'
import { PageHeader } from '../../app/PageHeader'
import {
  AssumptionBadge,
  DeltaBadge,
  EmptyState,
  ErrorPanel,
  KpiStrip,
  KpiTile,
  Panel,
  ResilienceStatusPill,
  Skeleton,
  SolverStatusPill,
  StatusPill,
} from '../../design'
import {
  formatDuration,
  formatEnergy,
  formatHour,
  formatInr,
  formatNumber,
  formatPercent,
  formatPower,
  formatRatio,
} from '../../domain/format'
import { FlowSchematic } from '../twin/FlowSchematic'
import { DayRibbon } from './DayRibbon'

/** The default campus day exactly as the backend defines it (empty body = all defaults). */
const DEFAULT_RUN: OptimizationRunRequest = {}

function findAssumption(run: OptimizationRunResponse | undefined, name: string): Assumption | undefined {
  return run?.assumptions.find((item) => item.name === name)
}

function RunButton({ hasResult, pending, onRun }: { hasResult: boolean; pending: boolean; onRun: () => void }) {
  const Icon = hasResult ? RotateCcw : Play
  return (
    <button
      type="button"
      onClick={onRun}
      disabled={pending}
      className="inline-flex items-center gap-2 rounded-control bg-emerald px-3.5 py-2 text-sm font-semibold text-ink-950 transition-colors duration-150 hover:bg-emerald/90 disabled:cursor-wait disabled:opacity-60"
    >
      <Icon aria-hidden size={15} strokeWidth={2.5} />
      {pending ? 'Running optimization…' : hasResult ? 'Run again' : 'Run optimization'}
    </button>
  )
}

function Kpis({ run, pending }: { run: OptimizationRunResponse | undefined; pending: boolean }) {
  const awaiting = 'Run the optimizer to see this.'
  const demandCharge = findAssumption(run, 'demand_charge_inr_per_kw')
  const b = run?.baseline_metrics
  const o = run?.optimized_metrics
  const i = run?.improvement
  const critical = run?.resilience.optimized.critical_load_served_percentage

  return (
    <KpiStrip>
      <KpiTile
        label="Total billed cost"
        loading={pending}
        value={o ? formatInr(o.total_billed_cost_inr) : null}
        delta={i && <DeltaBadge comparison={i.total_billed_cost_inr} />}
        caption={b ? `Baseline ${formatInr(b.total_billed_cost_inr)}` : awaiting}
        assumption={
          demandCharge && (
            <AssumptionBadge
              title={`Demand charge ${formatInr(demandCharge.value, 0)} per kW of peak`}
              description={demandCharge.description}
            />
          )
        }
      />
      <KpiTile
        label="Peak grid demand"
        loading={pending}
        value={o ? formatNumber(o.peak_grid_demand_kw, 1) : null}
        unit="kW"
        delta={i && <DeltaBadge comparison={i.peak_grid_demand_kw} />}
        caption={b ? `Baseline ${formatPower(b.peak_grid_demand_kw)}` : awaiting}
      />
      <KpiTile
        label="Carbon emissions"
        loading={pending}
        value={o ? formatNumber(o.carbon_emissions_kg, 0) : null}
        unit="kg CO₂e"
        delta={i && <DeltaBadge comparison={i.carbon_emissions_kg} />}
        caption={b ? `Baseline ${formatNumber(b.carbon_emissions_kg, 0)} kg CO₂e` : awaiting}
      />
      <KpiTile
        label="Critical load served"
        loading={pending}
        value={run ? formatPercent(critical) : null}
        caption={
          run
            ? `Baseline ${formatPercent(run.resilience.baseline.critical_load_served_percentage)}`
            : awaiting
        }
      />
    </KpiStrip>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="text-right text-sm text-fg tabular">{children}</dd>
    </div>
  )
}

function LatestRun({
  run,
  pending,
  error,
  onRun,
}: {
  run: OptimizationRunResponse | undefined
  pending: boolean
  error: unknown
  onRun: () => void
}) {
  if (error) return <ErrorPanel error={error} onRetry={onRun} />
  if (pending) {
    return (
      <div className="space-y-3" aria-busy>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-3/4" />
      </div>
    )
  }
  if (!run) {
    return (
      <EmptyState
        title="No optimization has run in this session"
        description="Run the default campus day to compare the optimized schedule with the rule-based baseline. Nothing is shown until the backend returns a result."
        action={<RunButton hasResult={false} pending={false} onRun={onRun} />}
      />
    )
  }
  const { solver, validation } = run
  const methodText =
    solver.method === 'lexicographic' ? `Priority order, ${solver.priority_stages.length} stages` : 'Single stage'
  return (
    <div>
      <dl className="divide-y divide-line">
        <Row label="Solver">
          <SolverStatusPill status={solver.status} />
        </Row>
        <Row label="Method">{methodText}</Row>
        <Row label="Solve time">{formatDuration(solver.solve_time_ms)}</Row>
        <Row label="Model size">
          {solver.num_variables} variables, {solver.num_binary_variables} binary
        </Row>
        <Row label="Independent validation">
          {validation.optimized_schedule_valid ? (
            <StatusPill tone="positive">Passed {validation.checks.length} checks</StatusPill>
          ) : (
            <StatusPill tone="critical">Failed</StatusPill>
          )}
        </Row>
        <Row label="Load service">
          <ResilienceStatusPill status={run.resilience.optimized.resilience_status} />
        </Row>
      </dl>
      {run.warnings.length > 0 && (
        <details className="group mt-3 rounded-control border border-line bg-ink-950/40">
          <summary className="cursor-pointer list-none px-3 py-2 text-sm text-fg-muted hover:text-fg">
            {run.warnings.length} {run.warnings.length === 1 ? 'note' : 'notes'} from the backend
          </summary>
          <ul className="space-y-2 border-t border-line px-3 py-3 text-xs leading-relaxed text-fg-muted">
            {run.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}

function CampusAssets({ scenario }: { scenario: CampusScenario }) {
  const battery = scenario.battery
  const ev = scenario.ev
  const solarPeak = Math.max(...scenario.solar_generation_kw)
  const roundTrip = (battery?.charge_efficiency ?? 1) * (battery?.discharge_efficiency ?? 1)
  return (
    <dl className="divide-y divide-line">
      <Row label="Solar forecast peak">{formatPower(solarPeak)}</Row>
      <Row label="Battery">
        {formatEnergy(battery?.capacity_kwh, 0)}, {formatPower(battery?.max_discharge_kw, 0)}
      </Row>
      <Row label="Battery round-trip efficiency">{formatRatio(roundTrip)}</Row>
      <Row label="Battery wear cost">
        <span className="inline-flex items-center gap-2">
          {formatInr(battery?.wear_cost_inr_per_kwh, 0)} per kWh cycled
          <AssumptionBadge align="end" title="Battery wear cost" description="Simulation assumption, not a verified market price. Half is charged per kWh in, half per kWh out." />
        </span>
      </Row>
      <Row label="EV fleet">
        {formatEnergy(ev?.required_energy_kwh, 0)} between {formatHour(ev?.available_from_hour)} and{' '}
        {formatHour(ev?.deadline_hour)}
      </Row>
      <Row label="Grid import limit">{formatPower(scenario.grid?.max_import_kw, 0)}</Row>
      <Row label="Demand charge">
        <span className="inline-flex items-center gap-2">
          {formatInr(scenario.billing?.demand_charge_inr_per_kw, 0)} per kW of peak
          <AssumptionBadge align="end" title="Demand charge" description="Daily-equivalent simulation assumption, not a real utility tariff." />
        </span>
      </Row>
    </dl>
  )
}

export function CommandCenterPage() {
  const queryClient = useQueryClient()
  const scenario = useDefaultScenario()
  // Show a result from earlier in this session, but never run without being asked.
  const [requested, setRequested] = useState(
    () => queryClient.getQueryData(queryKeys.run(DEFAULT_RUN)) !== undefined,
  )
  const run = useRun(requested ? DEFAULT_RUN : null)
  const pending = run.isFetching
  const onRun = () => (requested ? void run.refetch() : setRequested(true))

  return (
    <>
      <PageHeader
        title="Command Center"
        description="One simulated day on a university campus: what it needs, what the sun provides, and how the optimizer schedules the battery and EV charging against a rule-based baseline."
        context={<StatusPill tone="neutral">Default campus day, synthetic data</StatusPill>}
        actions={<RunButton hasResult={Boolean(run.data)} pending={pending} onRun={onRun} />}
      />

      <div className="space-y-5">
        <DayRibbon
          scenario={scenario.data}
          run={run.data}
          loading={scenario.isPending}
          error={scenario.error}
          onRetry={() => void scenario.refetch()}
        />

        <section aria-label="Key results">
          <Kpis run={run.data} pending={pending} />
        </section>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          <Panel title="Latest run" description="Solver status and the independent physics check.">
            <LatestRun run={run.data} pending={pending} error={run.error} onRun={onRun} />
          </Panel>
          <Panel title="Campus assets" description="Scenario inputs from the backend.">
            {scenario.data ? (
              <CampusAssets scenario={scenario.data} />
            ) : scenario.isError ? (
              <ErrorPanel error={scenario.error} onRetry={() => void scenario.refetch()} />
            ) : (
              <div className="space-y-3" aria-busy>
                {[0, 1, 2, 3, 4].map((i) => (
                  <Skeleton key={i} className="h-5 w-full" />
                ))}
              </div>
            )}
          </Panel>
          <Panel
            title="Energy flow"
            description="The campus layout the Digital Twin animates hour by hour."
            className="lg:col-span-2 2xl:col-span-1"
            actions={
              <Link to="/twin" className="text-xs font-medium text-cyan hover:underline">
                Open the Digital Twin
              </Link>
            }
          >
            <FlowSchematic caption="Layout only. Live hourly flows for each scenario are in the Digital Twin." />
          </Panel>
        </div>
      </div>
    </>
  )
}
