/**
 * GridWise Copilot engine: a rule-based explanation engine, not an AI model.
 * Question in, Answer out. Pure and deterministic; it never sends a request.
 */
import type { OptimizationRunResponse, PresetId } from '../../../api/types'
import type { Answer } from './answer'
import { actions, batteryHour, bill, carbon, clarify, comparison, criticalUnserved, hourOverview, objective, peak, protectedLoads, summary, unsupported, whatIf, type BuildInput, type Draft } from './answers'
import type { ContextSnapshot } from './context'
import { evidenceBuilder, seg } from './evidence'
import { parseQuestion, type IntentId } from './intents'

export const ENGINE_LABEL = 'Rule-based explanation engine · Not an AI model'

export interface EngineInput {
  /** The response the context describes. */
  run: OptimizationRunResponse
  context: ContextSnapshot
  /** Other presets' responses already loaded in this session, for genuine comparisons. */
  presetRuns?: Partial<Record<PresetId, OptimizationRunResponse>>
}

const BUILDERS: Record<IntentId, (input: BuildInput) => Draft> = {
  summary,
  battery_hour: batteryHour,
  hour: hourOverview,
  bill,
  peak,
  carbon,
  protected_loads: protectedLoads,
  critical_unserved: criticalUnserved,
  comparison,
  objective,
  actions,
  whatif: whatIf,
  unsupported,
  clarify: () => clarify(),
}

let counter = 0

export function answerQuestion(question: string, input: EngineInput, id = `a${++counter}`): Answer {
  const parsed = parseQuestion(question)
  // An hour or schedule named in the question overrides the selected one, for this answer only.
  let context: ContextSnapshot = {
    ...input.context,
    hour: parsed.hour ?? input.context.hour,
    view: parsed.view ?? input.context.view,
  }
  let run = input.run
  const others = input.presetRuns ?? {}

  // A preset named in the question: use its loaded result, or say it is not loaded.
  if (parsed.presetId && !(context.source.kind === 'preset' && context.source.presetId === parsed.presetId)) {
    const named = others[parsed.presetId]
    if (!named) {
      const E = evidenceBuilder(run, context, others)
      return {
        id,
        intent: parsed.intent,
        question,
        context,
        status: 'needs-data',
        title: seg`That preset’s results are not loaded`,
        summary: seg`The results of the preset you named are not loaded in this session, so the Copilot cannot answer from them. Open it in Analytics or select it in the Copilot workspace.`,
        facts: [],
        math: [],
        considerations: [],
        unavailable: [],
        evidence: E.list(),
        links: [{ label: 'Open the five-preset comparison in Analytics', to: '/analytics#scenarios' }],
        followUps: [],
      }
    }
    run = named
    context = { ...context, source: { kind: 'preset', presetId: parsed.presetId, name: named.scenario_name } }
  }

  const E = evidenceBuilder(run, context, others)
  try {
    const draft = BUILDERS[parsed.intent]({ run, context, E, parsed, others })
    return { id, intent: parsed.intent, question, context, ...draft, evidence: E.list() }
  } catch {
    // A value the answer needs is missing from the response: say so rather than guess.
    return {
      id,
      intent: parsed.intent,
      question,
      context,
      status: 'needs-data',
      title: seg`This answer could not be built`,
      summary: seg`A value this answer needs is missing from the results, so no answer is shown rather than a guess.`,
      facts: [],
      math: [],
      considerations: [],
      unavailable: [],
      evidence: [],
      links: [],
      followUps: ['Summarize the current scenario in simple language.'],
    }
  }
}
