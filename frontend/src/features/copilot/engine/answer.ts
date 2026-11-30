import type { ContextSnapshot } from './context'
import type { Evidence, Segment } from './evidence'
import type { IntentId } from './intents'

export interface AnswerLink {
  label: string
  to: string
}

/**
 * One Copilot answer. The four sections are kept apart on purpose:
 * - facts: values the backend returned (or scenario inputs it echoed);
 * - math: formulas and identities, with their inputs as evidence;
 * - considerations: suggestions for operators, always labelled as simulated;
 * - unavailable: what the data cannot tell.
 */
export interface Answer {
  id: string
  intent: IntentId
  question: string
  context: ContextSnapshot
  status: 'answered' | 'unsupported' | 'clarify' | 'needs-data'
  title: Segment[]
  summary: Segment[]
  facts: Segment[][]
  math: Segment[][]
  considerations: Segment[][]
  unavailable: Segment[][]
  evidence: Evidence[]
  links: AnswerLink[]
  followUps: string[]
}

export const CONSIDERATION_NOTE = 'A suggestion from the simulated GridWise plan. GridWise doesn’t control real equipment.'
