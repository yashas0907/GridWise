import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type { MetricComparison } from '../api/types'
import { formatSignedPercent } from '../domain/format'
import { cn } from './cn'
import { isNegligibleChange } from './delta'

const TONE = {
  improved: 'text-emerald bg-emerald/10',
  worsened: 'text-danger bg-danger/10',
  unchanged: 'text-fg-muted bg-surface-700',
} as const

const VERDICT_TEXT = {
  improved: 'better than baseline',
  worsened: 'worse than baseline',
  unchanged: 'same as baseline',
} as const

interface DeltaBadgeProps {
  comparison: Pick<MetricComparison, 'baseline' | 'absolute_change' | 'verdict'>
  /** Used when the baseline is zero and a percentage is undefined, or when display="absolute". */
  formatAbsolute?: (value: number) => string
  /**
   * "percent" (default): relative change of the value. "absolute": the change itself in its own
   * unit, e.g. percentage points for a value that is already a percentage.
   */
  display?: 'percent' | 'absolute'
  className?: string
}

/**
 * How a value moved against the baseline. The arrow and sign show the direction of the
 * value itself (a falling peak is "−24.6%"); the colour shows whether that is good,
 * which comes from the backend's verdict, never from the sign. A change that rounds to zero
 * at display precision shows as "Same", whatever the verdict.
 */
export function DeltaBadge({ comparison, formatAbsolute, display = 'percent', className }: DeltaBadgeProps) {
  const { baseline, absolute_change: change } = comparison
  const same = isNegligibleChange(comparison, display, formatAbsolute)
  const verdict = same ? 'unchanged' : comparison.verdict
  const percent =
    display === 'percent' && Math.abs(baseline) > 1e-12 ? (change / Math.abs(baseline)) * 100 : null
  const absoluteText = formatAbsolute ? formatAbsolute(Math.abs(change)) : null
  const signedAbsolute =
    absoluteText !== null ? `${change > 0 ? '+' : change < 0 ? '−' : ''}${absoluteText}` : null
  const text = same ? 'Same' : percent !== null ? formatSignedPercent(percent) : (signedAbsolute ?? formatSignedPercent(0))
  const Icon = same ? Minus : change < 0 ? ArrowDownRight : ArrowUpRight

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium tabular',
        TONE[verdict],
        className,
      )}
      aria-label={same ? 'Same as baseline' : `${text}, ${VERDICT_TEXT[verdict]}`}
      data-verdict={verdict}
    >
      <Icon aria-hidden size={13} strokeWidth={2.25} />
      {text}
    </span>
  )
}
