import type { ResilienceStatus, SolverStatus } from '../api/types'

export type Tone = 'positive' | 'caution' | 'critical' | 'neutral' | 'info'

/** Plain-language label, tone and explanation for each backend resilience status. */
export const RESILIENCE_STATUS: Record<ResilienceStatus, { tone: Tone; label: string; title: string }> = {
  fully_served: {
    tone: 'positive',
    label: 'Fully served',
    title: 'All critical and flexible demand and the EV requirement were served.',
  },
  critical_load_protected: {
    tone: 'caution',
    label: 'Critical load protected',
    title: 'All critical demand was served; some flexible load or EV energy was not.',
  },
  critical_load_at_risk: {
    tone: 'critical',
    label: 'Critical load at risk',
    title: 'Some critical demand could not be served.',
  },
  infeasible: {
    tone: 'critical',
    label: 'Infeasible',
    title: 'No physically valid schedule exists for this scenario.',
  },
}

/** Only status "optimal" is ever called optimal; a time-limited answer says so. */
export function solverStatusMeta(status: SolverStatus): { tone: Tone; label: string } {
  switch (status) {
    case 'optimal':
      return { tone: 'positive', label: 'Proven optimal' }
    case 'time_limit_feasible':
      return { tone: 'caution', label: 'Feasible, not proven optimal' }
    case 'infeasible':
      return { tone: 'critical', label: 'Infeasible' }
    default:
      return { tone: 'critical', label: 'Solver failed' }
  }
}
