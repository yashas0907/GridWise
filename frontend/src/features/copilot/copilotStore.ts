/**
 * The Copilot's shared state, kept by <CopilotProvider> in the app shell:
 * - `current`: the context of the workspace on screen, registered by that workspace with the
 *   response it is already showing (so the Copilot never needs a request of its own);
 * - `studioRun`: the last run the user submitted in the Optimization Studio (never a draft);
 * - `answers`: one conversation, shared by the Copilot workspace and the Explain panel.
 */
import { createContext, useContext, useEffect, useRef } from 'react'
import type { OptimizationRunResponse, PresetId } from '../../api/types'
import type { ScheduleView } from '../../domain/resilience'
import type { Answer } from './engine/answer'
import type { ContextSnapshot, Workspace } from './engine/context'

export interface CopilotTarget {
  context: ContextSnapshot
  run: OptimizationRunResponse
}

export interface CopilotState {
  current: CopilotTarget | null
  studioRun: CopilotTarget | null
  answers: Answer[]
  /** Answers a question about `target` and adds it to the conversation. */
  ask: (question: string, target: CopilotTarget) => Answer
  clear: () => void
  register: (target: CopilotTarget | null, owner: symbol) => void
  setStudioRun: (target: CopilotTarget) => void
  panelOpen: boolean
  openPanel: () => void
  closePanel: () => void
}

export const CopilotContext = createContext<CopilotState | null>(null)

export function useCopilot(): CopilotState {
  const state = useContext(CopilotContext)
  if (!state) throw new Error('useCopilot needs a <CopilotProvider>')
  return state
}

/** A stable identity for a target: same run, schedule, hour and workspace. */
export function targetKey(target: CopilotTarget | null): string {
  if (!target) return ''
  const { context } = target
  const source = context.source.kind === 'preset' ? `p:${context.source.presetId}` : `s:${context.source.requestKey}`
  return `${context.workspace}|${source}|${context.view}|${context.hour}`
}

/**
 * Called by each workspace with what it is showing, or null while it has no results. The
 * Explain panel then explains exactly that preset or Studio run, schedule and hour.
 */
export function useRegisterCopilotContext(target: CopilotTarget | null, owner: symbol) {
  const state = useContext(CopilotContext)
  const register = state?.register
  // A new target object is built on every render; re-register only when what it describes
  // changes (same key and same response object means the same target).
  const latest = useRef(target)
  useEffect(() => {
    latest.current = target
  })
  const key = targetKey(target)
  const run = target?.run
  useEffect(() => {
    if (!register) return
    register(latest.current, owner)
    return () => register(null, owner)
  }, [register, key, run, owner])
}

/** The target for a workspace showing a preset's results, or null while they load. */
export function presetTarget(
  workspace: Workspace,
  presetId: PresetId | null,
  run: OptimizationRunResponse | undefined,
  view: ScheduleView,
  hour: number,
): CopilotTarget | null {
  if (!presetId || !run) return null
  return { run, context: { workspace, source: { kind: 'preset', presetId, name: run.scenario_name }, view, hour } }
}
