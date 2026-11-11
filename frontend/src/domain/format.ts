/**
 * Display formatters. All of them:
 * - return an em dash for null, undefined or non-finite input (never "NaN" or "undefined");
 * - round to a fixed display precision, so solver noise such as 128.720001 shows as 128.7;
 * - never show a negative zero ("-0.0").
 */

export const EMPTY = '—'

function isNumber(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

/** Round, then remove a negative zero produced by rounding a tiny negative number. */
function clean(value: number, decimals: number): number {
  const factor = 10 ** decimals
  const rounded = Math.round(value * factor) / factor
  return Object.is(rounded, -0) ? 0 : rounded
}

const numberFormats = new Map<string, Intl.NumberFormat>()

function numberFormat(decimals: number, minDecimals = decimals): Intl.NumberFormat {
  const key = `${decimals}:${minDecimals}`
  let format = numberFormats.get(key)
  if (!format) {
    format = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: minDecimals,
      maximumFractionDigits: decimals,
    })
    numberFormats.set(key, format)
  }
  return format
}

/** Plain number with Indian digit grouping (1,23,456.7). */
export function formatNumber(value: number | null | undefined, decimals = 1): string {
  if (!isNumber(value)) return EMPTY
  return numberFormat(decimals).format(clean(value, decimals))
}

/** Indian rupees with Indian grouping: 175140 -> "₹1,75,140". */
export function formatInr(value: number | null | undefined, decimals = 0): string {
  if (!isNumber(value)) return EMPTY
  const amount = clean(value, decimals)
  const sign = amount < 0 ? '−' : ''
  return `${sign}₹${numberFormat(decimals).format(Math.abs(amount))}`
}

export function formatPower(kw: number | null | undefined, decimals = 1): string {
  return isNumber(kw) ? `${formatNumber(kw, decimals)} kW` : EMPTY
}

export function formatEnergy(kwh: number | null | undefined, decimals = 1): string {
  return isNumber(kwh) ? `${formatNumber(kwh, decimals)} kWh` : EMPTY
}

/** A percentage already expressed on a 0-100 scale: 96.287 -> "96.3%". */
export function formatPercent(value: number | null | undefined, decimals = 1): string {
  return isNumber(value) ? `${numberFormat(decimals).format(clean(value, decimals))}%` : EMPTY
}

/** A ratio on a 0-1 scale shown as a percentage: 0.301 -> "30.1%". */
export function formatRatio(value: number | null | undefined, decimals = 1): string {
  return isNumber(value) ? formatPercent(value * 100, decimals) : EMPTY
}

/** Signed change for deltas, with a real minus sign: -2.98 -> "−3.0%", 0 -> "0.0%". */
export function formatSignedPercent(value: number | null | undefined, decimals = 1): string {
  if (!isNumber(value)) return EMPTY
  const rounded = clean(value, decimals)
  const body = numberFormat(decimals).format(Math.abs(rounded))
  if (rounded > 0) return `+${body}%`
  if (rounded < 0) return `−${body}%`
  return `${body}%`
}

/** Start of an hour slot: 14 -> "14:00". Hour 24 is the end of the day. */
export function formatHour(hour: number | null | undefined): string {
  if (!isNumber(hour) || !Number.isInteger(hour) || hour < 0 || hour > 24) return EMPTY
  return `${String(hour).padStart(2, '0')}:00`
}

/** The one-hour slot an hourly value covers: 14 -> "14:00–15:00". */
export function formatHourRange(hour: number | null | undefined): string {
  if (!isNumber(hour) || !Number.isInteger(hour) || hour < 0 || hour > 23) return EMPTY
  return `${formatHour(hour)}–${formatHour(hour + 1)}`
}

/** Solver and request timings: 52.4 -> "52 ms", 1240 -> "1.24 s". */
export function formatDuration(ms: number | null | undefined): string {
  if (!isNumber(ms) || ms < 0) return EMPTY
  if (ms < 1) return '<1 ms'
  if (ms < 1000) return `${Math.round(ms)} ms`
  return `${(ms / 1000).toFixed(2)} s`
}

/** Turns hour indices into compact ranges: [14,15,16,20] -> "14:00–17:00, 20:00–21:00". */
export function formatHourSpans(hours: readonly number[]): string {
  if (hours.length === 0) return 'none'
  const sorted = [...new Set(hours)].sort((a, b) => a - b)
  const spans: string[] = []
  let start = sorted[0]
  let previous = sorted[0]
  for (const hour of [...sorted.slice(1), Number.NaN]) {
    if (hour === previous + 1) {
      previous = hour
      continue
    }
    spans.push(`${formatHour(start)}–${formatHour(previous + 1)}`)
    start = hour
    previous = hour
  }
  return spans.join(', ')
}

/**
 * A wall-clock time in the browser's time zone, 24-hour: 1731400325000 -> "14:32:05".
 * Used only for times this browser itself recorded (for example when a result arrived).
 */
export function formatClockTime(epochMs: number | null | undefined): string {
  if (!isNumber(epochMs) || epochMs <= 0) return EMPTY
  return new Date(epochMs).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}
