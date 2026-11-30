/**
 * Evidence: the only way a number can reach a Copilot answer.
 *
 * Answers are lists of segments. A segment is either literal text, which may not contain a
 * single digit, or an Evidence record whose value was read from the backend response through
 * its field path (or computed by a stated formula from such values). So every number a user
 * sees is traceable to a field, and the tests check every path and every formula.
 */
import type { OptimizationRunResponse } from '../../../api/types'
import { formatEnergy, formatHour, formatHourRange, formatInr, formatNumber, formatPercent, formatPower } from '../../../domain/format'
import type { ContextSnapshot } from './context'

export type EvidenceCategory =
  /** A backend result: schedule, metric, comparison, resilience or solver field. */
  | 'simulation'
  /** A scenario input the backend echoed back (tariff, limits, outage hours). */
  | 'input'
  /** A backend assumption record. */
  | 'assumption'
  /** Calculated here from other values by the formula shown. */
  | 'derived'
  /** What the user is looking at: the selected hour or schedule. */
  | 'context'

export type EvidenceUnit =
  | 'kW' | 'kWh' | 'INR' | 'INR/kWh' | 'INR/kW' | 'INR/kg' | 'kg' | 'kg/kWh'
  | '%' | 'fraction' | 'hour' | 'clock' | 'hours' | 'count' | 'weight' | 'text'

export interface Evidence {
  id: string
  label: string
  value: number | string | boolean
  unit: EvidenceUnit
  /** Field path in the response ("optimized_schedule.battery_charge_kw[2]"), "context.hour", or "derived". */
  path: string
  category: EvidenceCategory
  /** Set when the value comes from another preset's response (by preset id), not the current one. */
  source?: string
  /** For derived evidence: how it was calculated, and from which evidence. */
  formula?: string
  inputs?: string[]
  /** For derived evidence: recomputes the value from the run, so tests can check it. */
  recompute?: (run: OptimizationRunResponse, context: ContextSnapshot) => number | string | boolean
  decimals?: number
}

export type Segment = string | Evidence

export function isEvidence(segment: Segment): segment is Evidence {
  return typeof segment !== 'string'
}

/**
 * Builds a sentence from literal text and evidence:  seg`Charging at ${power} in ${hour}.`
 * Text parts, literal or interpolated words such as "optimized", may not contain digits (checked
 * by the tests on every answer): numbers come only from evidence.
 */
export function seg(strings: TemplateStringsArray, ...values: Array<Evidence | string>): Segment[] {
  const out: Segment[] = []
  strings.forEach((text, index) => {
    const value = index < values.length ? values[index] : undefined
    const pushText = (t: string) => {
      if (!t) return
      const last = out.length - 1
      if (last >= 0 && typeof out[last] === 'string') out[last] = (out[last] as string) + t
      else out.push(t)
    }
    pushText(text)
    if (typeof value === 'string') pushText(value)
    else if (value) out.push(value)
  })
  return out
}

const PATH_TOKEN = /([^.[\]]+)|\[(\d+)\]/g

/** Reads "a.b[3].c" from an object; undefined when any step is missing. */
export function resolvePath(root: unknown, path: string): unknown {
  let current: unknown = root
  for (const match of path.matchAll(PATH_TOKEN)) {
    if (current === null || current === undefined) return undefined
    const key = match[1] ?? Number(match[2])
    current = (current as Record<string | number, unknown>)[key]
  }
  return current
}

export function formatEvidence(e: Evidence): string {
  const v = e.value
  if (typeof v === 'boolean') return v ? 'yes' : 'no'
  if (typeof v === 'string') return v
  const d = e.decimals
  switch (e.unit) {
    case 'kW':
      return formatPower(v, d ?? 1)
    case 'kWh':
      return formatEnergy(v, d ?? 1)
    case 'INR':
      return formatInr(v, d ?? 0)
    case 'INR/kWh':
      return `${formatInr(v, d ?? 2)}/kWh`
    case 'INR/kW':
      return `${formatInr(v, d ?? 0)}/kW`
    case 'INR/kg':
      return `${formatInr(v, d ?? 0)}/kg`
    case 'kg':
      return `${formatNumber(v, d ?? 1)} kg`
    case 'kg/kWh':
      return `${formatNumber(v, d ?? 2)} kg/kWh`
    case '%':
      return formatPercent(v, d ?? 1)
    case 'fraction':
      return formatPercent(v * 100, d ?? 0)
    case 'hour':
      return formatHourRange(v)
    case 'clock':
      return formatHour(v)
    case 'hours':
      return `${formatNumber(v, 0)} h`
    case 'count':
      return formatNumber(v, 0)
    case 'weight':
      return formatNumber(v, d ?? 2)
    case 'text':
      return String(v)
  }
}

/** Renders segments as plain text (for screen readers, tests and copying). */
export function plainText(segments: Segment[]): string {
  return segments.map((s) => (isEvidence(s) ? formatEvidence(s) : s)).join('')
}

/**
 * Creates evidence for one answer. `field` reads the value from the response through the
 * path, so a path that does not resolve throws instead of producing a made-up value.
 */
export function evidenceBuilder(
  run: OptimizationRunResponse,
  context: ContextSnapshot,
  others: Partial<Record<string, OptimizationRunResponse>> = {},
) {
  const items: Evidence[] = []
  const byKey = new Map<string, Evidence>()
  const add = (e: Omit<Evidence, 'id'>): Evidence => {
    const key = `${e.source ?? ''}|${e.path}|${e.unit}|${e.label}`
    const existing = byKey.get(key)
    if (existing) return existing
    const evidence = { ...e, id: `e${items.length + 1}` }
    items.push(evidence)
    byKey.set(key, evidence)
    return evidence
  }

  return {
    field(path: string, label: string, unit: EvidenceUnit, options: { category?: EvidenceCategory; decimals?: number } = {}): Evidence {
      const value = resolvePath(run, path)
      if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') {
        throw new Error(`Copilot evidence path does not resolve to a value: ${path}`)
      }
      return add({ label, value, unit, path, category: options.category ?? (path.startsWith('scenario.') ? 'input' : 'simulation'), decimals: options.decimals })
    },
    /** A value from another preset's response, which must already be loaded. */
    other(source: string, path: string, label: string, unit: EvidenceUnit, options: { decimals?: number } = {}): Evidence {
      const response = others[source]
      if (!response) throw new Error(`Copilot evidence needs the response of ${source}, which is not loaded`)
      const value = resolvePath(response, path)
      if (typeof value !== 'number' && typeof value !== 'string' && typeof value !== 'boolean') {
        throw new Error(`Copilot evidence path does not resolve to a value: ${source}:${path}`)
      }
      return add({ label, value, unit, path, source, category: path.startsWith('scenario.') ? 'input' : 'simulation', decimals: options.decimals })
    },
    derived(
      label: string,
      unit: EvidenceUnit,
      formula: string,
      inputs: Evidence[],
      recompute: (run: OptimizationRunResponse, context: ContextSnapshot) => number | string | boolean,
      options: { decimals?: number } = {},
    ): Evidence {
      return add({ label, value: recompute(run, context), unit, path: 'derived', category: 'derived', formula, inputs: inputs.map((e) => e.id), recompute, decimals: options.decimals })
    },
    hour(label = 'Selected hour', hour = context.hour): Evidence {
      return add({
        label,
        value: hour,
        unit: 'hour',
        path: hour === context.hour ? 'context.hour' : 'derived',
        category: hour === context.hour ? 'context' : 'derived',
        formula: hour === context.hour ? undefined : 'hour index of the schedule entry',
        recompute: hour === context.hour ? undefined : () => hour,
      })
    },
    list: () => items,
  }
}

export type EvidenceBuilder = ReturnType<typeof evidenceBuilder>

const PLAIN_WORDS: Array<[RegExp, string]> = [
  [/,?\s*optimized( schedule)?$/i, ', with GridWise'],
  [/,?\s*baseline( schedule)?$/i, ', without GridWise'],
  [/\boptimized against baseline\b/gi, 'with GridWise vs without'],
  [/\bTotal billed cost\b/g, 'Electricity bill'],
  [/\bDemand charge\b/g, 'Peak charge'],
  [/\bdemand charge\b/g, 'peak charge'],
  [/\bPeak grid (import|demand)\b/g, 'Peak grid use'],
  [/\bGrid import\b/g, 'Power from the grid'],
  [/\bTariff\b/g, 'Price'],
  [/\bCritical\b/g, 'Essential'],
  [/\bcritical\b/g, 'essential'],
  [/\bunserved\b/g, 'not supplied'],
  [/\bcurtailed\b/g, 'wasted'],
  [/\bstate of charge\b/gi, 'battery level'],
  [/\boutages\b/g, 'blackouts'],
  [/\boutage\b/g, 'blackout'],
]

/** An evidence label in the interface's plain words (the stored label and field path stay as they are). */
export function plainLabel(label: string): string {
  return PLAIN_WORDS.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), label)
}
