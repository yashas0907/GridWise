/**
 * TEST FIXTURES ONLY. Never imported by application code. They stand in for backend
 * responses so component tests run without a server; the numbers are arbitrary and are
 * not GridWise results.
 */
import type { CampusScenario, PresetSummary } from '../api/types'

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
