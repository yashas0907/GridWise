import { usePaint } from '../campus/campusTheme'
import type { OptimizationRunResponse } from '../../api/types'
import { cn } from '../../design'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHourRange, formatPercent, formatPower } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { twinHour } from '../../domain/twin'

const VIEWS: ScheduleView[] = ['optimized', 'baseline']

function Bar({ value, max, color, marker }: { value: number | null; max: number; color: string; marker?: number }) {
  const pct = value === null || max <= 0 ? 0 : Math.min(100, (100 * value) / max)
  return (
    <div className="relative h-1.5 rounded-full bg-white/[0.06]" aria-hidden>
      <div className="h-full rounded-full transition-[width] duration-300" style={{ width: `${pct}%`, background: color }} />
      {marker !== undefined && max > 0 && <div className="absolute -top-1 h-3.5 w-px bg-fg-muted" style={{ left: `${Math.min(100, (100 * marker) / max)}%` }} />}
    </div>
  )
}

/**
 * The selected hour beside the campus: both schedules side by side, so the effect of the
 * plan on this hour is visible at a glance. Values from `twinHour`; scales from the run.
 */
export function HourRail({ run, hour, view }: { run: OptimizationRunResponse; hour: number; view: ScheduleView }) {
  const paint = usePaint()
  const h = { optimized: twinHour(run, 'optimized', hour), baseline: twinHour(run, 'baseline', hour) }
  const gridMax = Math.max(...run.baseline_schedule.grid_import_kw, ...run.optimized_schedule.grid_import_kw, 1)
  const peak = { optimized: run.optimized_metrics.peak_grid_demand_kw, baseline: run.baseline_metrics.peak_grid_demand_kw }
  const battery = h.optimized.battery
  const label = (v: ScheduleView) => (v === 'optimized' ? 'With GridWise' : 'Without GridWise')

  return (
    <div className="flex h-full flex-col gap-5 text-sm">
      <div>
        <p className="text-[13px] font-medium text-fg-subtle">Selected hour</p>
        <p className="mt-1 font-mono text-3xl font-semibold tracking-tight text-fg tabular">{formatHourRange(hour)}</p>
        <p className={cn('mt-1 text-xs', h.optimized.gridAvailable ? 'text-fg-subtle' : 'text-danger')}>
          {h.optimized.gridAvailable ? `Power costs ₹${h.optimized.grid.tariffInrPerKwh?.toFixed(2) ?? '—'}/kWh · grid on` : 'Blackout: the campus runs on solar and the battery'}
        </p>
      </div>

      <section aria-label="Power from the grid this hour">
        <h3 className="flex items-center justify-between text-xs text-fg-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full" style={{ background: paint(ENERGY_COLORS.grid) }} />
            From the grid
          </span>
          <span className="text-fg-subtle">tick: day’s peak</span>
        </h3>
        <dl className="mt-2 space-y-2.5">
          {VIEWS.map((v) => (
            <div key={v} className="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1">
              <dt className={cn('text-xs', v === view ? 'text-fg-muted' : 'text-fg-subtle')}>{label(v)}</dt>
              <dd className="font-semibold text-fg tabular">{h[v].gridAvailable ? formatPower(h[v].grid.importKw) : 'Blackout'}</dd>
              <dd className="col-span-2">
                <Bar value={h[v].grid.importKw} max={gridMax} color={v === 'optimized' ? paint('#b2d86b') : paint('#a99c94')} marker={peak[v]} />
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-label="Battery this hour">
        <h3 className="flex items-center gap-1.5 text-xs text-fg-muted">
          <span aria-hidden className="size-1.5 rounded-full" style={{ background: paint(ENERGY_COLORS.battery) }} />
          Battery, with GridWise
        </h3>
        <div className="mt-2 flex items-end gap-3">
          <div className="relative h-16 w-7 overflow-hidden rounded-[4px] border border-white/10 bg-white/[0.04]" aria-hidden>
            <div className="absolute inset-x-0 bottom-0 transition-[height] duration-300" style={{ height: `${battery.socEndKwh === null ? 0 : (100 * battery.socEndKwh) / battery.capacityKwh}%`, background: paint(ENERGY_COLORS.battery) }} />
            <div className="absolute inset-x-0 h-px bg-white/50" style={{ bottom: `${(100 * battery.minSocKwh) / battery.capacityKwh}%` }} />
            <div className="absolute inset-x-0 h-px bg-white/50" style={{ bottom: `${(100 * battery.maxSocKwh) / battery.capacityKwh}%` }} />
          </div>
          <div className="min-w-0 space-y-0.5">
            <p className="text-xl font-semibold text-fg tabular">
              <span className="sr-only">Battery level at the end of the hour: </span>
              {battery.socEndKwh === null ? '—' : formatPercent((100 * battery.socEndKwh) / battery.capacityKwh, 0)}
            </p>
            <p className="text-xs text-fg-muted tabular">
              {formatEnergy(battery.socEndKwh, 0)} ·{' '}
              {battery.mode === 'charging' ? `filling ${formatPower(battery.chargeKw)}` : battery.mode === 'discharging' ? `giving ${formatPower(battery.dischargeKw)}` : 'resting'}
            </p>
            <p className="text-[11px] text-fg-subtle tabular">
              Without GridWise: {h.baseline.battery.mode === 'charging' ? `filling ${formatPower(h.baseline.battery.chargeKw)}` : h.baseline.battery.mode === 'discharging' ? `giving ${formatPower(h.baseline.battery.dischargeKw)}` : 'resting'}
            </p>
          </div>
        </div>
      </section>

      <dl className="mt-auto grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4">
        <div>
          <dt className="text-[11px] text-fg-subtle">Solar used</dt>
          <dd className="font-semibold text-fg tabular">{formatPower(h[view].solar.usedKw)}</dd>
          <dd className="text-[11px] text-fg-subtle tabular">of {formatPower(h[view].solar.availableKw)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-fg-subtle">Campus needs</dt>
          <dd className="font-semibold text-fg tabular">{formatPower(h[view].totalDemandKw)}</dd>
          <dd className="text-[11px] text-fg-subtle">buildings + cars</dd>
        </div>
      </dl>
    </div>
  )
}
