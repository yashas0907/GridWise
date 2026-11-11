import type { MetricComparison } from '../api/types'
import { formatSignedPercent } from '../domain/format'

/** A formatted magnitude that reads as zero: "0.0%", "0.0 pp", "₹0", "0 kWh". */
const READS_AS_ZERO = /^₹?0(\.0+)?(?![\d.])/

/**
 * Whether a change is too small to show at display precision. Solver noise such as a peak
 * that moves by 0.000001 kW must not be presented as an improvement, even though the backend's
 * strict comparison calls it one. Only the display changes; the backend verdict is untouched.
 */
export function isNegligibleChange(
  comparison: Pick<MetricComparison, 'baseline' | 'absolute_change'>,
  display: 'percent' | 'absolute' = 'percent',
  formatAbsolute?: (value: number) => string,
): boolean {
  const { baseline, absolute_change: change } = comparison
  if (!Number.isFinite(change) || change === 0) return true
  if (display === 'percent' && Math.abs(baseline) > 1e-12) {
    // Test the exact text the badge would show, so the rule and the display can never disagree.
    return READS_AS_ZERO.test(formatSignedPercent((change / Math.abs(baseline)) * 100))
  }
  return formatAbsolute ? READS_AS_ZERO.test(formatAbsolute(Math.abs(change))) : false
}
