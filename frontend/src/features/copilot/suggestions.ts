/** Suggested questions, chosen from what the current results actually contain. */
import { formatHour } from '../../domain/format'
import type { CopilotTarget } from './copilotStore'

export interface TopicGroup {
  id: string
  label: string
  questions: string[]
}

const hasOutage = (target: CopilotTarget) => target.run.scenario.grid.availability.some((up) => !up)
const criticalShort = (target: CopilotTarget) => target.run.resilience[target.context.view].unserved_critical_energy_kwh > 0.05

export function topicGroups(target: CopilotTarget): TopicGroup[] {
  const at = formatHour(target.context.hour)
  return [
    {
      id: 'start',
      label: 'Getting started',
      questions: ['What does GridWise do?', 'How do I use the Digital Twin?', 'What are the limitations and assumptions?'],
    },
    {
      id: 'hour',
      label: 'This hour',
      questions: [`Why did the battery charge or discharge at ${at}?`, `What happens during ${at}?`],
    },
    {
      id: 'cost',
      label: 'Cost and peak',
      questions: ['Why did the bill change?', 'Why is the peak what it is?', 'What is a demand charge?'],
    },
    { id: 'solar', label: 'Solar and carbon', questions: ['How much solar was used?', 'Why is the optimized carbon result different?'] },
    {
      id: 'resilience',
      label: 'Resilience',
      questions: [
        hasOutage(target) ? 'Which loads were protected during an outage?' : 'Which loads were protected?',
        ...(criticalShort(target) ? ['Why was critical load not fully served?'] : []),
      ],
    },
    {
      id: 'compare',
      label: 'How the optimizer works',
      questions: ['Explain the difference between baseline and optimized schedules.', 'What does the optimizer minimize?'],
    },
    {
      id: 'next',
      label: 'Operations and what-if',
      questions: [
        'What operational actions should the campus operator consider?',
        'What happens when battery capacity changes?',
        'What if solar is reduced by 30%?',
      ],
    },
    { id: 'summary', label: 'Overview', questions: ['Summarize the current scenario in simple language.'] },
  ]
}

/** A short list for the Explain panel, led by what the workspace it was opened from shows. */
export function quickQuestions(target: CopilotTarget): string[] {
  const at = formatHour(target.context.hour)
  const battery = `Why did the battery charge or discharge at ${at}?`
  const hour = `What happens during ${at}?`
  const protectedLoads = hasOutage(target) ? 'Which loads were protected during an outage?' : 'Which loads were protected?'
  const byWorkspace: Record<string, string[]> = {
    twin: [hour, battery, 'Why is the peak what it is?', 'Summarize the current scenario in simple language.'],
    resilience: [protectedLoads, ...(criticalShort(target) ? ['Why was critical load not fully served?'] : []), battery, 'What operational actions should the campus operator consider?'],
    studio: ['Summarize the current scenario in simple language.', 'Why did the bill change?', 'Explain the difference between baseline and optimized schedules.', battery],
    analytics: ['Why did the bill change?', 'Why is the peak what it is?', 'Why is the optimized carbon result different?', protectedLoads],
  }
  return (
    byWorkspace[target.context.workspace] ?? [
      'Summarize the current scenario in simple language.',
      'Why did the bill change?',
      battery,
      'What operational actions should the campus operator consider?',
    ]
  )
}
