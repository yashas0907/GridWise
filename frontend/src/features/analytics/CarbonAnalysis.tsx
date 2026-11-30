import type { OptimizationRunResponse } from '../../api/types'
import { DeltaBadge, Panel } from '../../design'
import { ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHourRange, formatNumber } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { ChartSlot, MoreDetail } from './AnalyticsParts'
import { carbonCheck, hourlyCostAndCarbon, SCHEDULES, shownVerdict } from './analyticsModel'
import { CheckLine } from './CostBreakdown'

const LABEL: Record<ScheduleView, string> = { baseline: 'Without GridWise', optimized: 'With GridWise' }
const WORD = { improved: 'Better', worsened: 'Worse', unchanged: 'Same', neutral: 'No verdict', unavailable: 'Unavailable' } as const

/** Emissions from grid imports, hour by hour, with the scenario's own carbon intensity. */
export function CarbonAnalysis({ run, view, hour, onHour }: { run: OptimizationRunResponse; view: ScheduleView; hour: number; onHour: (hour: number) => void }) {
  const rows = hourlyCostAndCarbon(run)
  const comparison = run.improvement.carbon_emissions_kg
  const assumption = run.assumptions.find((item) => item.name === 'scenario_data')

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {SCHEDULES.map((schedule) => {
          const m = schedule === 'optimized' ? run.optimized_metrics : run.baseline_metrics
          const average = m.total_grid_import_kwh > 1e-9 ? m.carbon_emissions_kg / m.total_grid_import_kwh : null
          return (
            <div key={schedule} className="rounded-panel border border-line bg-surface-900 p-4" data-schedule={schedule}>
              <p className="text-sm font-semibold text-fg">{LABEL[schedule]}</p>
              <p className="mt-2 text-2xl font-semibold text-fg tabular">
                {formatNumber(m.carbon_emissions_kg, 0)} <span className="text-sm font-normal text-fg-muted">kg CO₂e</span>
              </p>
              <dl className="mt-2 space-y-1 text-xs text-fg-muted tabular">
                <div className="flex justify-between gap-3">
                  <dt>Grid energy imported</dt>
                  <dd className="text-fg">{formatEnergy(m.total_grid_import_kwh, 0)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt>Average intensity of imported energy</dt>
                  <dd className="text-fg">{average === null ? 'unavailable' : `${formatNumber(average, 3)} kg/kWh`}</dd>
                </div>
              </dl>
            </div>
          )
        })}
      </div>
      <p className="flex flex-wrap items-center gap-2 text-sm text-fg-muted">
        Carbon change, optimized against baseline: <DeltaBadge comparison={comparison} />
        <span className="text-xs text-fg-subtle">{WORD[shownVerdict(comparison)]}</span>
        <span className="text-xs text-fg-subtle">
          All the carbon here comes from grid power: solar and the battery add none.
        </span>
      </p>

      <MoreDetail label="Emissions hour by hour, with the check against the backend total">
      <Panel title="Emissions by hour" description="Grid power × carbon per kWh × 1 h, with and without GridWise, with the hourly intensity (dashed, right axis).">
        <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Legend">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3.5 rounded-[2px] border border-fg-subtle" style={{ backgroundImage: 'repeating-linear-gradient(45deg, var(--chart-baseline) 0 2px, transparent 2px 5px)' }} /> Without GridWise, kg (striped)
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3.5 rounded-[2px]" style={{ backgroundColor: ENERGY_COLORS.grid }} /> With GridWise, kg
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: ENERGY_COLORS.solar }} /> Grid carbon intensity, kg/kWh
          </li>
        </ul>
        <ChartSlot kind="hourlyCarbon" run={run} view={view} hour={hour} onHour={onHour} label="Emissions by hour, baseline and optimized, with grid carbon intensity. The table below has every value." />
        <div className="mt-3 space-y-1">
          {SCHEDULES.map((schedule) => (
            <CheckLine key={schedule} label={`${LABEL[schedule]} emissions`} check={carbonCheck(run, schedule)} format={(v) => `${formatNumber(v, 1)} kg`} />
          ))}
        </div>
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-accent hover:underline">Show emissions by hour as a table</summary>
          <div tabIndex={0} role="region" aria-label="Emissions by hour, scrollable" className="mt-2 max-w-full overflow-x-auto">
            <table className="w-full min-w-[520px] text-xs" aria-label="Emissions by hour, with and without GridWise">
              <thead className="text-fg-subtle">
                <tr>
                  {['Hour', 'Carbon per kWh (kg)', 'Grid without (kW)', 'Carbon without (kg)', 'Grid with GridWise (kW)', 'Carbon with (kg)'].map((h) => (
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
                    <td className="px-2 py-1 text-right">{formatNumber(row.carbonKgPerKwh, 2)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.baselineGridKw, 1)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.baselineCarbonKg, 1)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.optimizedGridKw, 1)}</td>
                    <td className="px-2 py-1 text-right">{formatNumber(row.optimizedCarbonKg, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </Panel>
      </MoreDetail>

      <div className="rounded-panel border border-line bg-ink-950/40 p-4 text-sm leading-relaxed text-fg-muted">
        <p className="font-medium text-fg">About this carbon data</p>
        <p className="mt-1">The hourly carbon intensities are synthetic scenario inputs, not measured grid data, so these are not real-world reductions.</p>
        {assumption && (
          <blockquote className="mt-2 border-l-2 border-line-strong pl-3 text-xs text-fg-subtle">
            Backend assumption (<span className="font-mono">{assumption.name}</span>): {assumption.description}
          </blockquote>
        )}
      </div>
    </div>
  )
}
