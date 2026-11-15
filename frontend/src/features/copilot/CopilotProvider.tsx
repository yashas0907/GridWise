import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { presetRunRequest, queryKeys } from '../../api/queries'
import type { OptimizationRunResponse, PresetId } from '../../api/types'
import { CopilotContext, type CopilotState, type CopilotTarget } from './copilotStore'
import type { Answer } from './engine/answer'
import { answerQuestion } from './engine/engine'
import { PRESET_IDS } from './engine/intents'

const MAX_ANSWERS = 40

export function CopilotProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient()
  const [registered, setRegistered] = useState<{ target: CopilotTarget; owner: symbol } | null>(null)
  const [studioRun, setStudioRunState] = useState<CopilotTarget | null>(null)
  const lastAnswer = useRef<Answer | null>(null)
  const [answers, setAnswers] = useState<Answer[]>([])
  const [panelOpen, setPanelOpen] = useState(false)

  const register = useCallback((target: CopilotTarget | null, owner: symbol) => {
    setRegistered((previous) => {
      if (target) return { target, owner }
      return previous?.owner === owner ? null : previous
    })
  }, [])

  const ask = useCallback(
    (question: string, target: CopilotTarget) => {
      // Other presets only from the cache: the Copilot itself never starts a run.
      const presetRuns: Partial<Record<PresetId, OptimizationRunResponse>> = {}
      for (const id of PRESET_IDS) {
        const cached = client.getQueryData<OptimizationRunResponse>(queryKeys.run(presetRunRequest(id)))
        if (cached) presetRuns[id] = cached
      }
      // The last answer gives short follow-ups ("and at 20:00?") their topic.
      const answer = answerQuestion(question, { run: target.run, context: target.context, presetRuns }, undefined, lastAnswer.current ?? undefined)
      lastAnswer.current = answer
      setAnswers((previous) => [...previous, answer].slice(-MAX_ANSWERS))
      return answer
    },
    [client],
  )

  const value = useMemo<CopilotState>(
    () => ({
      current: registered?.target ?? null,
      studioRun,
      answers,
      ask,
      clear: () => {
        lastAnswer.current = null
        setAnswers([])
      },
      register,
      setStudioRun: setStudioRunState,
      panelOpen,
      openPanel: () => setPanelOpen(true),
      closePanel: () => setPanelOpen(false),
    }),
    [registered, studioRun, answers, ask, register, panelOpen],
  )

  return <CopilotContext.Provider value={value}>{children}</CopilotContext.Provider>
}
