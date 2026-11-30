import { Check, TriangleExclamationPoint } from 'lucide-react'
import type { OptimizationRunResponse } from '../../api/types'
import { DeltaBadge, Panel } from '../../design'
import { ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHourRange, formatInr, formatNumber, formatPower } from '../../domain/format'
import { billNote } from '../../domain/performance'
import type { ScheduleView } from '../../domain/resilience'
import { ChartSlot, MoreDetail } from './AnalyticsParts'
import {
  BILL_PER_KWH_FORMULA,
  billPerKwhServed,
  costStack,
  demandChargeCheck,
  energyCostCheck,
  energyServed,
  hourlyCostAndCarbon,
  SCHEDULES,
  type TotalCheck,
} from './analyticsModel'

const LABEL: Record<ScheduleView, string> = { baseline: 'Without GridWise', optimized: 'With GridWise' }

/** "Sum of hourly values = backend total" with a visible tick or warning. */
export function CheckLine({ label, check, format }: { label: string; check: TotalCheck; format: (v: number) => string }) {
  return (
    <p className="flex items-start gap-1.5 text-xs text-fg-muted">
      {check.matches ? (
        <Check aria-hidden size={13} className="mt-0.5 shrink-0 text-emerald" />
      ) : (
        <TriangleExclamationPoint aria-hidden size={13} className="mt-0.5 shrink-0 text-warning" />
      )}
      <span>
        {label}: sum of the 24 hours {format(check.hourlySum)} {check.matches ? '=' : '≠'} backend total {format(check.backendTotal)}
        {check.matches ? '' : ' (mismatch)'}
      </span>
    </p>
  )
}

function StackCard({ run, view, scaleMax }: { run: OptimizationRunResponse; view: ScheduleView; scaleMax: number }) {
  const c = costStack(run, view)
  const served = energyServed(run, view)
  const perKwh = billPerKwhServed(run, view)
  const demand = demandChargeCheck(run, view)
  const pct = (value: number) => `${Math.max(0, (100 * value) / scaleMax)}%`
  const segments: Array<[string, number, string, string]> = [
    ['Energy charge', c.energyCharge, ENERGY_COLORS.grid, ''],
    ['Demand charge', c.demandCharge, ENERGY_COLORS.unservedFlexible, ''],
    ['Battery wear', c.wear, ENERGY_COLORS.battery, 'repeating-linear-gradient(45deg, rgba(0,0,0,0.35) 0 3px, transparent 3px 6px)'],
  ]
  return (
    <div className="min-w-0 rounded-panel border border-line bg-surface-900 p-4" data-schedule={view}>
      <p className="text-sm font-semibold text-fg">{LABEL[view]}</p>
      <div className="mt-3 flex h-4 w-full overflow-hidden rounded-full bg-surface-800" aria-hidden>
        {segments.map(([label, value, color, pattern]) => (
          <span key={label} style={{ width: pct(value), backgroundColor: color, backgroundImage: pattern || undefined }} />
        ))}
      </div>
      <dl className="mt-3 space-y-1 text-sm tabular">
        <div className="flex justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-fg-muted">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.grid }} /> Energy charge
          </dt>
          <dd className="text-fg">{formatInr(c.energyCharge)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-fg-muted">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.unservedFlexible }} /> + Demand charge
          </dt>
          <dd className="text-fg">{formatInr(c.demandCharge)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-line pt-1 font-semibold">
          <dt className="text-fg">= Total billed cost</dt>
          <dd className="text-fg">{formatInr(c.bill)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-fg-muted">
            <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.battery }} /> + Battery wear (not billed)
          </dt>
          <dd className="text-fg">{formatInr(c.wear)}</dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-line pt-1 font-semibold">
          <dt className="text-fg">= Total operating cost</dt>
          <dd className="text-fg">{formatInr(c.operating)}</dd>
        </div>
      </dl>
      {(!c.billAddsUp || !c.operatingAddsUp) && <p className="mt-2 text-xs text-warning">The backend totals do not add up at this precision.</p>}
      <div className="mt-4 rounded-control border border-line bg-ink-950/40 p-3 text-xs leading-relaxed text-fg-muted">
        <p>
          Demand charge = {formatInr(demand.rate)}/kW × peak {formatPower(demand.peakKw)} (at {formatHourRange(demand.peakHour)}) ={' '}
          {formatInr(demand.computed)} {demand.matches ? '✓' : '≠ backend'}
        </p>
        <p className="mt-1.5">
          <span className="text-fg">Billed cost per kWh served: {perKwh === null ? 'unavailable' : `${formatInr(perKwh, 2)}/kWh`}</span>
          <span className="block">
            {formatInr(c.bill)} ÷ {formatEnergy(served.totalKwh, 0)} served ({formatEnergy(served.buildingKwh, 0)} buildings + {formatEnergy(served.evKwh, 0)} EV).
            A normalized indicator, not the tariff.
          </span>
        </p>
      </div>
    </div>
  )
}

/** Where the bill comes from, and how the two schedules differ. */
export function CostBreakdown({ run, view, hour, onHour }: { run: OptimizationRunResponse; view: ScheduleView; hour: number; onHour: (hour: number) => void }) {
  const scaleMax = Math.max(costStack(run, 'baseline').operating, costStack(run, 'optimized').operating)
  const note = billNote(run)
  const rows = hourlyCostAndCarbon(run)
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {SCHEDULES.map((schedule) => (
          <StackCard key={schedule} run={run} view={schedule} scaleMax={scaleMax} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        Electricity bill, with GridWise vs without:
        <DeltaBadge comparison={run.improvement.total_billed_cost_inr} />
        <span className="text-xs text-fg-subtle">{BILL_PER_KWH_FORMULA}.</span>
      </div>
      {note && (
        <p role="note" className="rounded-control border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-warning">
          {note.text}
        </p>
      )}

      <MoreDetail label="Energy charge hour by hour, with the check against the backend total">
      <Panel
        title="Energy charge by hour"
        description="Grid power × price × 1 h, with and without GridWise. The peak charge is set by a single hour: the day’s highest grid import (marked “Peak”)."
      >
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3.5 rounded-[2px] border border-fg-subtle" style={{ backgroundImage: 'repeating-linear-gradient(45deg, var(--chart-baseline) 0 2px, transparent 2px 5px)' }} /> Without GridWise (striped)
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3.5 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.grid }} /> With GridWise
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: ENERGY_COLORS.unservedFlexible }} /> Peak hour {view === 'optimized' ? 'with' : 'without'} GridWise
          </li>
        </ul>
        <ChartSlot kind="hourlyCost" run={run} view={view} hour={hour} onHour={onHour} label="Energy charge by hour, baseline and optimized. The table below has every value." />
        <div className="mt-3 space-y-1">
          {SCHEDULES.map((schedule) => (
            <CheckLine key={schedule} label={`${LABEL[schedule]} energy charge`} check={energyCostCheck(run, schedule)} format={(v) => formatInr(v)} />
          ))}
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-accent hover:underline">Show energy charge by hour as a table</summary>
          <div tabIndex={0} role="region" aria-label="Energy charge by hour, scrollable" className="mt-2 max-w-full overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs" aria-label="Energy charge by hour, with and without GridWise">
              <thead className="text-fg-subtle">
                <tr>
                  {['Hour', 'Price (₹/kWh)', 'Grid without (kW)', 'Cost without (₹)', 'Grid with GridWise (kW)', 'Cost with (₹)'].map((h) => (
                    <th key={h} scope="col" className="px-2 py-1.5 text-right font-normal first:text-left">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.hour} className="border-t border-line tabular">
                    <th scope="row" className="px-2 py-1 text-left font-normal text-fg-muted">
                      {formatHourRange(row.hour)}
                    </th>
                    <td className="px-2 py-1 text-right">{formatNumber(row.tariffInrPerKwh, 2)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.baselineGridKw, 1)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.baselineCostInr, 0)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.optimizedGridKw, 1)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.optimizedCostInr, 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>

      </MoreDetail>

      <Panel title="Costs that are never billed" description="These only guide GridWise’s choices; they are never part of any bill.">
        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          {SCHEDULES.map((schedule) => {
            const m = schedule === 'optimized' ? run.optimized_metrics : run.baseline_metrics
            return (
              <div key={schedule} className="rounded-control border border-line p-3">
                <h3 className="text-xs font-medium text-fg-subtle">{LABEL[schedule]}</h3>
                <dl>
                  <div className="mt-1 flex justify-between gap-3">
                    <dt className="text-fg-muted">Carbon penalty (objective only)</dt>
                    <dd className="text-fg tabular">{formatInr(m.carbon_penalty_inr)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-fg-muted">Objective value</dt>
                    <dd className="text-fg tabular">{formatInr(m.objective_value_inr)}</dd>
                  </div>
                </dl>
              </div>
            )
          })}
        </div>
      </Panel>
    </div>
  )
}
