import { cn } from '../../design'
import { ENERGY_COLORS } from '../../domain/energy'
import { formatHourRange, formatHourSpans } from '../../domain/format'
import { NODE_TITLES } from '../twin/cards'
import { formatEvidence, plainLabel, type Evidence } from './engine/evidence'
import { evidenceAssets, evidenceHours, evidencePairs } from './engine/visuals'

const ASSETS = ['grid', 'solar', 'battery', 'ev', 'critical', 'flexible'] as const

/**
 * The answer's evidence drawn: baseline against optimized for each paired value, the hours the
 * answer cites on a 24-hour strip, and the assets whose fields it reads. Built only from the
 * answer's evidence records; the exact values and their fields are in the evidence list.
 */
export function EvidenceVisual({ evidence, contextHour }: { evidence: Evidence[]; contextHour: number }) {
  const pairs = evidencePairs(evidence).slice(0, 4)
  const hours = evidenceHours(evidence)
  const assets = evidenceAssets(evidence)
  if (pairs.length === 0 && hours.length === 0 && assets.length === 0) return null
  const cited = new Set(hours)

  return (
    <figure className="mt-4 rounded-control border border-line bg-ink-950/40 p-3" aria-label="What this answer’s evidence points at">
      {pairs.length > 0 && (
        <div className="space-y-2.5">
          {pairs.map((pair) => {
            const b = pair.baseline.value as number
            const o = pair.optimized.value as number
            const max = Math.max(b, o) || 1
            return (
              <div key={pair.key}>
                <p className="text-[11px] text-fg-muted">{plainLabel(pair.label)}</p>
                {([
                  ['Without GridWise', pair.baseline, b, 'var(--chart-baseline)'],
                  ['With GridWise', pair.optimized, o, 'var(--color-emerald)'],
                ] as const).map(([name, e, v, color]) => (
                  <div key={name} className="mt-1 grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-2 text-[11px]">
                    <span className="text-fg-subtle">{name}</span>
                    <span aria-hidden className="h-1.5 rounded-full bg-fg/[0.08]">
                      <span data-evidence={e.id} className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${(100 * v) / max}%`, background: color }} />
                    </span>
                    <span className="font-medium text-fg tabular">{formatEvidence(e)}</span>
                  </div>
                ))}
              </div>
            )
          })}
        </div>
      )}

      {hours.length > 0 && (
        <div className={cn(pairs.length > 0 && 'mt-3 border-t border-line pt-3')}>
          <p className="text-[11px] text-fg-muted">
            Hours referenced <span className="text-fg-subtle">(outlined: the hour on screen)</span>:{' '}
            <span className="text-fg tabular">{hours.length === 1 ? formatHourRange(hours[0]) : formatHourSpans(hours)}</span>
          </p>
          <div aria-hidden className="mt-1.5 grid grid-cols-24 gap-px">
            {Array.from({ length: 24 }, (_, h) => (
              <span
                key={h}
                className={cn('h-2.5 rounded-[2px]', cited.has(h) ? 'bg-accent' : 'bg-fg/[0.08]', h === contextHour && 'outline outline-1 outline-offset-1 outline-fg-muted')}
              />
            ))}
          </div>
          <div aria-hidden className="mt-0.5 flex justify-between text-[10px] text-fg-subtle tabular">
            <span>00:00</span>
            <span>12:00</span>
            <span>24:00</span>
          </div>
        </div>
      )}

      {assets.length > 0 && (
        <div className={cn((pairs.length > 0 || hours.length > 0) && 'mt-3 border-t border-line pt-3')}>
          <p className="sr-only">Assets the evidence reads: {assets.map((id) => NODE_TITLES[id]).join(', ')}.</p>
          <ul aria-hidden className="flex flex-wrap gap-1.5">
            {ASSETS.map((id) => {
              const on = assets.includes(id)
              return (
                <li key={id} className={cn('inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-[11px]', on ? 'border-line-strong text-fg' : 'border-line text-fg-subtle')}>
                  <span className="size-1.5 rounded-full" style={{ background: on ? ENERGY_COLORS[id] : 'var(--chart-axis)' }} />
                  {NODE_TITLES[id]}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </figure>
  )
}
