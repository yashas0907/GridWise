/**
 * GridWise Copilot engine: a rule-based explanation engine, not an AI model.
 * Question in, Answer out. Pure and deterministic; it never sends a request.
 */
import type { OptimizationRunResponse, PresetId } from '../../../api/types'
import type { Answer } from './answer'
import { actions, batteryHour, bill, carbon, clarify, comparison, criticalUnserved, decision, hourOverview, objective, peak, protectedLoads, summary, unsupported, whatIf, type BuildInput, type Draft } from './answers'
import type { ContextSnapshot } from './context'
import { evidenceBuilder, seg } from './evidence'
import { parseQuestion, type IntentId, type ParsedQuestion } from './intents'
import { about, glossary, howTo, limits, solar } from './knowledge'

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
  decision,
  bill,
  peak,
  carbon,
  protected_loads: protectedLoads,
  critical_unserved: criticalUnserved,
  comparison,
  objective,
  actions,
  whatif: whatIf,
  about,
  glossary,
  howto: howTo,
  limits,
  solar,
  unsupported,
  clarify: () => clarify(),
}

let counter = 0

/** Intents a short follow-up ("and at 20:00?", "what about the baseline?") can continue. */
const CONTINUABLE = new Set<IntentId>(['summary', 'battery_hour', 'hour', 'decision', 'bill', 'peak', 'carbon', 'protected_loads', 'critical_unserved', 'comparison', 'solar', 'actions', 'glossary'])

/**
 * A question the rules cannot place on its own, but which names only an hour, a schedule or a
 * preset (or just asks "why?"), continues the previous answer's topic with the new context.
 */
export function continueFrom(parsed: ParsedQuestion, question: string, previous?: Pick<Answer, 'intent'> & { term?: ParsedQuestion['term'] }): ParsedQuestion {
  if (!previous || !CONTINUABLE.has(previous.intent)) return parsed
  const text = question.toLowerCase().trim()
  const short = text.split(/\s+/).length <= 9
  const namesContext = parsed.hour !== undefined || parsed.view !== undefined || parsed.presetId !== undefined
  const followWords = /^(and|what about|how about|why|and why|then|also|same for|in the|for the|at)\b/.test(text) || /^why\??$/.test(text)
  // "And at 20:00?" reads as an hour question and "What about the baseline?" as a comparison;
  // as short follow-ups that only change the context, they keep the previous topic.
  const placeable = parsed.intent === 'clarify' || ((parsed.intent === 'hour' || parsed.intent === 'comparison') && followWords && namesContext)
  if (placeable && short && (namesContext || followWords)) return { ...parsed, intent: previous.intent, term: previous.term }
  return parsed
}

export function answerQuestion(question: string, input: EngineInput, id = `a${++counter}`, previous?: Answer): Answer {
  const parsed = continueFrom(parseQuestion(question), question, previous)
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
    // "Right now" in a simulation is the selected hour: say so before anything else.
    if (parsed.simulatedNow && draft.status === 'answered') {
      draft.summary = [...seg`Simulated, not measured: “now” here is the selected hour of this scenario. `, ...draft.summary]
      draft.unavailable.unshift(seg`GridWise has no measurements from a real campus. Change the hour on any timeline to ask about another hour.`)
    }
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
