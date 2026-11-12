/**
 * Links from an answer to the workspaces that show the same thing, and grounded links into the
 * Optimization Studio for what-if questions. Links only navigate: nothing is submitted.
 */
import type { OptimizationRunResponse } from '../../../api/types'
import {
  CONTROL_SPECS,
  controlsFromScenario,
  decodeOverrides,
  encodeOverrides,
  type ControlKey,
  type Overrides,
  type StudioControls,
} from '../../studio/studioModel'
import type { AnswerLink } from './answer'
import type { ContextSnapshot } from './context'

/** Twin, Analytics and Resilience Center links for a preset, at the answer's schedule and hour. */
export function workspaceLinks(context: ContextSnapshot, section?: 'energy' | 'economics' | 'carbon' | 'resilience' | 'scenarios'): AnswerLink[] {
  if (context.source.kind !== 'preset') {
    return [{ label: 'Open this run’s inputs in the Optimization Studio', to: studioUrl(context.source.baseId, context.source.overridesParam) }]
  }
  const search = `?preset=${context.source.presetId}&view=${context.view}&hour=${context.hour}`
  return [
    { label: 'Show this hour in the Digital Twin', to: `/twin${search}` },
    { label: 'Open in Analytics', to: `/analytics${search}${section ? `#${section}` : ''}` },
    { label: 'Open in the Resilience Center', to: `/resilience${search}` },
  ]
}

export function studioUrl(baseId: 'normal_day' | 'default', overridesParam: string | null): string {
  const params = new URLSearchParams()
  if (baseId !== 'normal_day') params.set('base', baseId)
  if (overridesParam) params.set('c', overridesParam)
  const query = params.toString()
  return `/studio${query ? `?${query}` : ''}`
}

/** The Studio controls that define a preset relative to preset A (presets differ only in these). */
const PRESET_KEYS: ControlKey[] = ['outageHours', 'solarReductionHours', 'solarReductionFactor', 'batteryCapacity', 'chargePower', 'dischargePower', 'loadShedding']

function withinRange(key: ControlKey, value: StudioControls[ControlKey]): boolean {
  const spec = CONTROL_SPECS.find((s) => s.key === key)
  if (!spec || spec.kind !== 'number') return true
  return typeof value === 'number' && value >= spec.min - 1e-9 && value <= spec.max + 1e-9
}

/**
 * A Studio link that reproduces the answer's scenario and applies `change` on top. For a preset,
 * the scenario's own Studio controls are taken from the backend's scenario; for a Studio run, its
 * submitted changes are reused. Returns null if a value would be outside the Studio's ranges.
 */
export function whatIfStudioLink(context: ContextSnapshot, run: OptimizationRunResponse, change: Overrides): string | null {
  let baseId: 'normal_day' | 'default' = 'normal_day'
  let overrides: Overrides = {}
  if (context.source.kind === 'studio') {
    baseId = context.source.baseId
    overrides = decodeOverrides(context.source.overridesParam).overrides
  } else {
    const controls = controlsFromScenario(run.scenario)
    for (const key of PRESET_KEYS) {
      if (key === 'solarReductionFactor' && controls.solarReductionHours.length === 0) continue
      if (key === 'loadShedding' && controls.loadShedding) continue
      ;(overrides as Record<string, unknown>)[key] = controls[key]
    }
  }
  const merged = { ...overrides, ...change }
  for (const [key, value] of Object.entries(merged) as Array<[ControlKey, StudioControls[ControlKey]]>) {
    if (!withinRange(key, value)) return null
  }
  return studioUrl(baseId, encodeOverrides(merged))
}
