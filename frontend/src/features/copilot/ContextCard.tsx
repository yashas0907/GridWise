import { formatEnergy, formatHourRange, formatHourSpans } from '../../domain/format'
import { cn } from '../../design'
import type { CopilotTarget } from './copilotStore'
import { WORKSPACE_LABEL } from './engine/context'

/** What the Copilot is explaining right now: which results, schedule and hour. */
export function ContextCard({ target, className }: { target: CopilotTarget; className?: string }) {
  const { context, run } = target
  const outage = run.scenario.grid.availability.flatMap((up, hour) => (up ? [] : [hour]))
  const gridDown = !run.scenario.grid.availability[context.hour]
  const rows: Array<[string, string, string?]> = [
    ['Results', context.source.kind === 'preset' ? `Scenario: ${context.source.name}` : `${context.source.name}, run in the Studio`],
    ['Showing', context.view === 'optimized' ? 'With GridWise' : 'Without GridWise (simple rules)'],
    ['Hour', `${formatHourRange(context.hour)}${gridDown ? ', blackout' : ''}`, gridDown ? 'text-danger' : undefined],
    ['Blackout', outage.length > 0 ? formatHourSpans(outage) : 'None'],
    ['Battery', `${formatEnergy(run.scenario.battery.capacity_kwh, 0)}, ${run.scenario.battery.max_discharge_kw} kW`],
  ]
  return (
    <dl className={cn('grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2', className)}>
      {rows.map(([label, value, tone]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[11px] text-fg-subtle">{label}</dt>
          <dd className={cn('text-fg', tone)}>{value}</dd>
        </div>
      ))}
      {context.workspace !== 'copilot' && (
        <div className="min-w-0">
          <dt className="text-[11px] text-fg-subtle">Opened from</dt>
          <dd className="text-fg">{WORKSPACE_LABEL[context.workspace]}</dd>
        </div>
      )}
    </dl>
  )
}
