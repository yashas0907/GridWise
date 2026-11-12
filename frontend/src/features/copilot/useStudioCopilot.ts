import { useContext, useEffect, useRef } from 'react'
import { encodeOverrides, STUDIO_BASES, type Overrides } from '../studio/studioModel'
import type { StudioState } from '../studio/useStudio'
import { CopilotContext, targetKey, useRegisterCopilotContext, type CopilotTarget } from './copilotStore'

const OWNER = Symbol('optimization-studio')

/**
 * Makes the Studio's last submitted run explainable. Only a run the user submitted, and only
 * once its own result has arrived: the draft being edited is never explained, and while a new
 * submission is running nothing is registered (the result belongs to the request that made it).
 */
export function useStudioCopilot(studio: StudioState) {
  const { submission, result } = studio
  const data = result.data
  let target: CopilotTarget | null = null
  if (submission && data) {
    const overrides = Object.fromEntries(submission.changes.map((key) => [key, submission.controls[key]])) as Overrides
    target = {
      run: data,
      context: {
        workspace: 'studio',
        source: {
          kind: 'studio',
          name:
            submission.changes.length > 0
              ? `Custom scenario on ${STUDIO_BASES[submission.baseId].label}`
              : `${STUDIO_BASES[submission.baseId].label}, unchanged`,
          baseId: submission.baseId,
          overridesParam: encodeOverrides(overrides),
          requestKey: submission.key,
        },
        view: studio.view,
        hour: studio.hour,
      },
    }
  }
  useRegisterCopilotContext(target, OWNER)

  // Keep the last submitted run for the Copilot workspace, even after leaving the Studio.
  const setStudioRun = useContext(CopilotContext)?.setStudioRun
  const latest = useRef(target)
  useEffect(() => {
    latest.current = target
  })
  const key = targetKey(target)
  useEffect(() => {
    if (latest.current && setStudioRun) setStudioRun(latest.current)
  }, [key, data, setStudioRun])
}
