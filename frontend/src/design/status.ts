import type { ResilienceStatus, SolverStatus } from '../api/types'

export type Tone = 'positive' | 'caution' | 'critical' | 'neutral' | 'info'

/** Plain-language label, tone and explanation for each backend resilience status. */
export const RESILIENCE_STATUS: Record<ResilienceStatus, { tone: Tone; label: string; title: string }> = {
  fully_served: {
    tone: 'positive',
    label: 'Everything powered',
    title: 'Every building and every electric car got all the power it needed.',
  },
  critical_load_protected: {
    tone: 'caution',
    label: 'Essentials protected',
    title: 'Essential buildings kept full power; some less urgent use or EV charging was paused.',
  },
  critical_load_at_risk: {
    tone: 'critical',
    label: 'Essentials at risk',
    title: 'Even essential buildings lost some power.',
  },
  infeasible: {
    tone: 'critical',
    label: 'Impossible',
    title: 'No plan can meet this scenario’s limits.',
  },
}

/** Only status "optimal" is ever called optimal; a time-limited answer says so. */
export function solverStatusMeta(status: SolverStatus): { tone: Tone; label: string } {
  switch (status) {
    case 'optimal':
      return { tone: 'positive', label: 'Best plan (proven)' }
    case 'time_limit_feasible':
      return { tone: 'caution', label: 'Good plan, not proven best' }
    case 'infeasible':
      return { tone: 'critical', label: 'No plan possible' }
    default:
      return { tone: 'critical', label: 'Planning failed' }
  }
}
