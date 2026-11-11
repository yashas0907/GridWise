import { ChartColumn, Leaf, ReceiptIndianRupee, Table2 } from 'lucide-react'
import { PlannedWorkspace } from '../shared/PlannedWorkspace'

export function AnalyticsPage() {
  return (
    <PlannedWorkspace
      path="/analytics"
      phase="Phase 4.5"
      capabilities={[
        {
          icon: Table2,
          title: 'Metric-by-metric comparison',
          description: 'Every baseline and optimized metric with its change and verdict, including the ones that get worse.',
          source: 'improvement',
        },
        {
          icon: ReceiptIndianRupee,
          title: 'Cost breakdown',
          description: 'Energy charge, demand charge and battery wear, with the assumptions behind each.',
          source: 'baseline_metrics, optimized_metrics, assumptions',
        },
        {
          icon: Leaf,
          title: 'Carbon by hour',
          description: 'Emissions from grid imports using hourly average grid intensity.',
          source: 'grid_carbon_kg_per_kwh, grid_import_kw',
        },
        {
          icon: ChartColumn,
          title: 'Scenario matrix',
          description: 'All five presets side by side: cost, peak, critical load served and unserved energy.',
          source: 'POST /api/optimization/run (preset)',
        },
      ]}
    />
  )
}
