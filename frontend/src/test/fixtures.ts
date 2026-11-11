/**
 * TEST FIXTURES ONLY. Never imported by application code. They stand in for backend
 * responses so component tests run without a server; the numbers are arbitrary and are
 * not GridWise results.
 */
import type { CampusScenario, OptimizationRunResponse, PresetSummary } from '../api/types'

const hours = (fn: (hour: number) => number) => Array.from({ length: 24 }, (_, hour) => fn(hour))

export const testScenario = {
  name: 'Test scenario',
  description: null,
  solar_generation_kw: hours((h) => (h >= 6 && h < 18 ? 100 : 0)),
  solar_multiplier: hours(() => 1),
  building_demand_kw: hours(() => 200),
  tariff_inr_per_kwh: hours((h) => (h >= 18 && h < 22 ? 10 : 6)),
  grid_carbon_kg_per_kwh: hours(() => 0.7),
  battery: {
    capacity_kwh: 500,
    min_soc_fraction: 0.1,
    max_soc_fraction: 0.9,
    initial_soc_fraction: 0.5,
    max_charge_kw: 100,
    max_discharge_kw: 100,
    charge_efficiency: 0.9,
    discharge_efficiency: 0.9,
    end_of_day_soc_at_least_initial: true,
    wear_cost_inr_per_kwh: 3,
  },
  ev: { required_energy_kwh: 120, max_charge_kw: 40, available_from_hour: 8, deadline_hour: 18 },
  grid: { max_import_kw: 600, availability: Array.from({ length: 24 }, () => true) },
  billing: { demand_charge_inr_per_kw: 15 },
  resilience: {
    allow_load_shedding: false,
    critical_load_fraction: 0.35,
    unserved_critical_penalty_inr_per_kwh: 200,
    unserved_flexible_penalty_inr_per_kwh: 20,
  },
} satisfies CampusScenario

export const testPresets: PresetSummary[] = [
  {
    id: 'normal_day',
    name: 'Test preset A',
    description: 'No disruption.',
    outage_hours: [],
    solar_multiplier_hours: [],
    solar_multiplier: 1,
  },
  {
    id: 'extended_grid_failure',
    name: 'Test preset C',
    description: 'Outage.',
    outage_hours: [14, 15, 16, 17],
    solar_multiplier_hours: [],
    solar_multiplier: 1,
  },
]

const comparison = (baseline: number, optimized: number, lowerIsBetter = true) => ({
  baseline,
  optimized,
  absolute_change: optimized - baseline,
  improvement_percent: ((lowerIsBetter ? baseline - optimized : optimized - baseline) / baseline) * 100,
  verdict: optimized === baseline ? 'unchanged' : (optimized < baseline) === lowerIsBetter ? 'improved' : 'worsened',
})

/** Only the fields the Command Center reads; cast for brevity. */
export const testRun = {
  scenario_name: 'Test scenario',
  baseline_metrics: { total_billed_cost_inr: 1000, peak_grid_demand_kw: 500, carbon_emissions_kg: 300 },
  optimized_metrics: { total_billed_cost_inr: 900, peak_grid_demand_kw: 400.04999, carbon_emissions_kg: 310 },
  improvement: {
    total_billed_cost_inr: comparison(1000, 900),
    peak_grid_demand_kw: comparison(500, 400.04999),
    carbon_emissions_kg: comparison(300, 310),
  },
  baseline_schedule: { grid_import_kw: hours(() => 200) },
  optimized_schedule: { grid_import_kw: hours(() => 180) },
  resilience: {
    baseline: { critical_load_served_percentage: 100, resilience_status: 'fully_served' },
    optimized: { critical_load_served_percentage: 100, resilience_status: 'fully_served' },
  },
  solver: {
    status: 'optimal',
    method: 'single_stage',
    priority_stages: [],
    solve_time_ms: 18.4,
    num_variables: 170,
    num_binary_variables: 24,
  },
  validation: { optimized_schedule_valid: true, checks: ['a', 'b', 'c'] },
  assumptions: [
    {
      name: 'demand_charge_inr_per_kw',
      value: 15,
      unit: 'INR per kW',
      kind: 'billing_assumption',
      description: 'Test assumption text.',
    },
  ],
  warnings: ['Test note one.'],
} as unknown as OptimizationRunResponse
