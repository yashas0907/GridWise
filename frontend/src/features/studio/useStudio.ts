import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { STUDIO_RUN_TIMEOUT_MS } from '../../api/config'
import { stableStringify, useDefaultScenario, usePresetScenario, useRun } from '../../api/queries'
import type { CampusScenario, OptimizationRunRequest } from '../../api/types'
import type { ScheduleView } from '../../domain/resilience'
import { readHour, readView } from '../shared/useScenarioParams'
import {
  applyOverrides,
  buildRequest,
  changedControls,
  controlsFromScenario,
  decodeOverrides,
  DEFAULT_STUDIO_BASE,
  defaultHour,
  encodeOverrides,
  normalizeOverrides,
  parseBase,
  STUDIO_BASES,
  validateDraft,
  type ControlKey,
  type Overrides,
  type StudioBaseId,
  type StudioControls,
} from './studioModel'

/** What was sent with the last click on Run, kept apart from the draft being edited. */
export interface Submission {
  baseId: StudioBaseId
  request: OptimizationRunRequest
  changes: ControlKey[]
  /** The control values that were submitted (the draft may move on). */
  controls: StudioControls
  key: string
  /** When this browser sent the run (its own clock), for the "last run" line. */
  ranAt: number
}

/**
 * The Studio's state.
 * - The draft (base + changed controls) lives in the URL, so a link restores it; it never runs.
 * - The submission is set only by `run()`; results always belong to the latest submission.
 * - Runs go through the request-keyed `useRun`, so identical requests share one cached result
 *   and a custom scenario can never share a cache entry with a preset.
 */
export function useStudio() {
  const [params, setParams] = useSearchParams()
  const requestedBase = params.get('base')
  const baseId: StudioBaseId = parseBase(requestedBase) ?? DEFAULT_STUDIO_BASE
  const decoded = useMemo(() => decodeOverrides(params.get('c')), [params])
  const linkProblems = [
    ...(requestedBase !== null && parseBase(requestedBase) === null ? [`unknown base "${requestedBase}"`] : []),
    ...decoded.rejected,
  ]

  // The base scenario exactly as the backend defines it.
  const presetScenario = usePresetScenario(baseId === 'normal_day' ? 'normal_day' : null)
  const defaultScenario = useDefaultScenario()
  const base = baseId === 'normal_day' ? presetScenario : defaultScenario
  const baseScenario: CampusScenario | undefined = base.data

  const baseControls = useMemo(() => (baseScenario ? controlsFromScenario(baseScenario) : null), [baseScenario])
  const overrides = useMemo(
    () => (baseControls ? normalizeOverrides(baseControls, decoded.overrides) : decoded.overrides),
    [baseControls, decoded.overrides],
  )
  const draft: StudioControls | null = baseControls ? applyOverrides(baseControls, overrides) : null
  const changes = baseControls && draft ? changedControls(baseControls, draft) : []
  const errors = draft ? validateDraft(draft, baseScenario) : {}
  const valid = Object.keys(errors).length === 0
  const draftRequest = baseScenario && baseControls && draft ? buildRequest(baseId, baseScenario, baseControls, draft) : null

  const [submission, setSubmission] = useState<Submission | null>(null)
  const result = useRun(submission?.request ?? null, { timeoutMs: STUDIO_RUN_TIMEOUT_MS })
  // The base scenario's own run, for "your changes against the base". Two genuine runs.
  const baseRequest = submission ? STUDIO_BASES[submission.baseId].request : null
  const needsBaseRun = submission !== null && stableStringify(submission.request) !== stableStringify(baseRequest)
  const baseResult = useRun(needsBaseRun ? baseRequest : null, { timeoutMs: STUDIO_RUN_TIMEOUT_MS })

  const draftKey = draftRequest ? stableStringify(draftRequest) : null
  const upToDate = submission !== null && draftKey === submission.key
  const canRun = draftRequest !== null && valid && !result.isFetching && !upToDate

  function writeParams(changesToParams: Record<string, string | null>) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changesToParams)) {
          if (value === null) next.delete(key)
          else next.set(key, value)
        }
        return next
      },
      { replace: true },
    )
  }

  function writeOverrides(next: Overrides) {
    const clean = baseControls ? normalizeOverrides(baseControls, next) : next
    writeParams({ c: encodeOverrides(clean) })
  }

  const scenarioForHour = result.data?.scenario
  return {
    baseId,
    base,
    baseScenario,
    baseControls,
    draft,
    changes,
    overrides,
    errors,
    valid,
    linkProblems,
    draftRequest,
    submission,
    result,
    baseResult,
    needsBaseRun,
    upToDate,
    canRun,
    view: readView(params) as ScheduleView,
    hour: readHour(params, defaultHour(scenarioForHour)),
    setControl<K extends ControlKey>(key: K, value: StudioControls[K]) {
      writeOverrides({ ...overrides, [key]: value })
    },
    /** Applies several controls at once (a starting point), on top of the current draft. */
    applyControls(changes: Overrides) {
      writeOverrides({ ...overrides, ...changes })
    },
    resetControl(key: ControlKey) {
      const next = { ...overrides }
      delete next[key]
      writeOverrides(next)
    },
    resetAll() {
      writeParams({ c: null })
    },
    /** Changes the base. `keepChanges` re-applies the changed controls on top of the new base. */
    switchBase(next: StudioBaseId, keepChanges: boolean) {
      writeParams({ base: next === DEFAULT_STUDIO_BASE ? null : next, c: keepChanges ? encodeOverrides(overrides) : null })
    },
    clearLinkProblems() {
      writeParams({ base: parseBase(requestedBase), c: encodeOverrides(overrides) })
    },
    setView(value: ScheduleView) {
      writeParams({ view: value })
    },
    setHour(value: number) {
      writeParams({ hour: String(value) })
    },
    run() {
      if (!canRun || !draftRequest || !draftKey || !draft) return
      setSubmission({ baseId, request: draftRequest, changes, controls: draft, key: draftKey, ranAt: Date.now() })
      writeParams({ hour: null })
    },
  }
}

export type StudioState = ReturnType<typeof useStudio>
