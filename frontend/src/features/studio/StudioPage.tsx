import { Gauge, ListChecks, Scale, SlidersHorizontal } from 'lucide-react'
import { PlannedWorkspace } from '../shared/PlannedWorkspace'

export function StudioPage() {
  return (
    <PlannedWorkspace
      path="/studio"
      phase="Phase 4.4"
      capabilities={[
        {
          icon: SlidersHorizontal,
          title: 'Scenario editor',
          description:
            'Battery size and wear cost, EV requirement, grid limit, demand charge and the solar multiplier, validated field by field.',
          source: 'GET /api/energy/scenario',
        },
        {
          icon: Scale,
          title: 'Optimizer priorities',
          description: 'Weights for energy cost, demand charge and carbon. Weights steer the optimizer; they never change the bill.',
          source: 'weights in POST /api/optimization/run',
        },
        {
          icon: ListChecks,
          title: 'Priority stages and validation',
          description: 'Each solver stage with its optimum and time, and the independent physics checks.',
          source: 'solver.priority_stages, validation',
        },
        {
          icon: Gauge,
          title: 'Schedule comparison',
          description: 'The optimized schedule against the rule-based baseline, hour by hour.',
          source: 'baseline_schedule, optimized_schedule',
        },
      ]}
    />
  )
}
