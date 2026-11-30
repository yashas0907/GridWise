/**
 * What an answer is about. Every answer keeps a copy of the context it was computed for, so
 * when the user moves to another preset or hour, earlier answers still say what they described.
 */
import type { PresetId } from '../../../api/types'
import { formatHourRange } from '../../../domain/format'
import type { ScheduleView } from '../../../domain/resilience'
import type { StudioBaseId } from '../../studio/studioModel'

export type Workspace = 'command' | 'twin' | 'resilience' | 'studio' | 'analytics' | 'copilot'

export const WORKSPACE_LABEL: Record<Workspace, string> = {
  command: 'Command Center',
  twin: 'Digital Twin',
  resilience: 'Resilience Center',
  studio: 'Optimization Studio',
  analytics: 'Analytics',
  copilot: 'Copilot',
}

export type ContextSource =
  | { kind: 'preset'; presetId: PresetId; name: string }
  /** A run the user submitted in the Optimization Studio (never an unsubmitted draft). */
  | { kind: 'studio'; name: string; baseId: StudioBaseId; overridesParam: string | null; requestKey: string }

export interface ContextSnapshot {
  workspace: Workspace
  source: ContextSource
  view: ScheduleView
  hour: number
}

export function contextLabel(context: ContextSnapshot): string {
  const what = context.source.kind === 'preset' ? context.source.name : `${context.source.name} (Studio run)`
  return `${what} · ${context.view === 'optimized' ? 'with GridWise' : 'without GridWise'} · ${formatHourRange(context.hour)}`
}

/** Two contexts describe the same results (same run, schedule and hour). */
export function sameContext(a: ContextSnapshot, b: ContextSnapshot): boolean {
  const key = (c: ContextSnapshot) => (c.source.kind === 'preset' ? `p:${c.source.presetId}` : `s:${c.source.requestKey}`)
  return key(a) === key(b) && a.view === b.view && a.hour === b.hour
}
