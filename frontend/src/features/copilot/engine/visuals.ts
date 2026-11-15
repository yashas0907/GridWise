/**
 * What an answer's evidence points at, for the evidence visual: the hours it cites, the assets
 * its fields belong to, and baseline/optimized pairs of the same quantity. Read only from the
 * evidence records (their field paths and values), so the visual can show nothing the answer
 * does not already contain.
 */
import type { TwinNodeId } from '../../../domain/twin'
import type { Evidence } from './evidence'

const HOURLY = /^(?:optimized_schedule|baseline_schedule|scenario)\.[a-z_.]+\[(\d+)\]$/

/** Hours cited by hourly fields or by hour-valued evidence, ascending. */
export function evidenceHours(evidence: Evidence[]): number[] {
  const hours = new Set<number>()
  for (const e of evidence) {
    if (e.source) continue
    const m = HOURLY.exec(e.path)
    if (m) hours.add(Number(m[1]))
    else if (e.unit === 'hour' && typeof e.value === 'number' && Number.isInteger(e.value) && e.value >= 0 && e.value <= 23) hours.add(e.value)
    else if (e.unit === 'text' && typeof e.value === 'string') {
      // Hour spans the answer states as text, e.g. "16:00–18:00, 22:00–24:00".
      for (const span of e.value.matchAll(/\b(\d{2}):00[–-](\d{2}):00\b/g)) {
        const from = Number(span[1])
        const to = Number(span[2])
        for (let h = from; h < to && h <= 23; h++) hours.add(h)
      }
    }
  }
  return [...hours].sort((a, b) => a - b)
}

const ASSET_RULES: Array<[RegExp, TwinNodeId]> = [
  [/grid|tariff|carbon|demand_charge|peak/, 'grid'],
  [/solar/, 'solar'],
  [/battery|soc/, 'battery'],
  [/(^|[._])ev_/, 'ev'],
  [/critical/, 'critical'],
  [/flexible/, 'flexible'],
]

/** Assets whose fields the evidence reads, in a fixed order. */
export function evidenceAssets(evidence: Evidence[]): TwinNodeId[] {
  const found = new Set<TwinNodeId>()
  for (const e of evidence) {
    if (e.path === 'derived' || e.path === 'context.hour') continue
    for (const [rule, id] of ASSET_RULES) if (rule.test(e.path)) found.add(id)
  }
  return (['grid', 'solar', 'battery', 'ev', 'critical', 'flexible'] as TwinNodeId[]).filter((id) => found.has(id))
}

export interface EvidencePair {
  key: string
  label: string
  baseline: Evidence
  optimized: Evidence
}

function pairKey(path: string): string | null {
  const m = /^(?:(baseline|optimized)_(metrics|schedule)\.(.+)|resilience\.(baseline|optimized)\.(.+))$/.exec(path)
  if (!m) return null
  return m[1] ? `${m[2]}.${m[3]}` : `resilience.${m[5]}`
}

const side = (path: string) => (path.includes('optimized') ? 'optimized' : 'baseline')

/** Baseline and optimized values of the same field, both present and non-negative numbers. */
export function evidencePairs(evidence: Evidence[]): EvidencePair[] {
  const groups = new Map<string, Partial<Record<'baseline' | 'optimized', Evidence>>>()
  for (const e of evidence) {
    if (typeof e.value !== 'number' || e.value < 0) continue
    const key = pairKey(e.path)
    if (!key) continue
    const k = `${e.source ?? ''}|${key}|${e.unit}`
    groups.set(k, { ...groups.get(k), [side(e.path)]: e })
  }
  const pairs: EvidencePair[] = []
  for (const [key, g] of groups) {
    if (!g.baseline || !g.optimized) continue
    const label = g.optimized.label.replace(/^(optimized|baseline)\s+/i, '').replace(/,?\s*(optimized|baseline)( schedule)?$/i, '')
    pairs.push({ key, label: label.charAt(0).toUpperCase() + label.slice(1), baseline: g.baseline, optimized: g.optimized })
  }
  return pairs
}
