/**
 * TEST FIXTURE ONLY: a small, internally consistent resilience run (never used by the app).
 *
 * Every hour: 200 kW building demand = 70 kW critical + 130 kW flexible, 120 kWh EV need
 * (40 kW, hours 8-10). Outage hours 18-20 ("outage" mode). The battery delivers 250 kWh in
 * the outage in both schedules:
 *   baseline  100, 100, 50 kW -> critical unserved 20 kWh (hour 20), flexible unserved 330 kWh
 *   optimized  90,  90, 70 kW -> critical unserved 0,               flexible unserved 350 kWh
 * so both serve the same total energy; the optimizer moves the shortfall to flexible load.
 */
import type { OptimizationRunResponse, PresetSummary } from '../api/types'
import { testScenario } from './fixtures'

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const OUTAGE = new Set([18, 19, 20])

export const resiliencePresets: PresetSummary[] = [
  {
    id: 'normal_day',
    name: 'A - Normal test day',
    description: 'Test: grid available all day.',
    outage_hours: [],
    solar_multiplier_hours: [],
    solar_multiplier: 1,
  },
  {
    id: 'evening_grid_failure',
    name: 'B - Evening test outage',
    description: 'Test: outage 18:00-21:00.',
    outage_hours: [18, 19, 20],
    solar_multiplier_hours: [],
    solar_multiplier: 1,
  },
  {
    id: 'extended_grid_failure',
    name: 'C - Extended test outage',
    description: 'Test: outage with reduced solar.',
    outage_hours: [18, 19, 20],
    solar_multiplier_hours: [10, 11, 12],
    solar_multiplier: 0.7,
  },
]

function schedule(discharge: Record<number, number>, outage: boolean, finalRecharge: boolean) {
  const solar = testScenario.solar_generation_kw
  const crit = HOURS.map(() => 70)
  const flex = HOURS.map(() => 130)
  const critServed = [...crit]
  const flexServed = [...flex]
  const dis = HOURS.map((h) => (outage ? discharge[h] ?? 0 : 0))
  const charge = HOURS.map((h) => (finalRecharge && outage && h >= 21 ? 250 / 3 : 0))
  const ev = HOURS.map((h) => (h >= 8 && h <= 10 ? 40 : 0))
  if (outage) {
    for (const h of OUTAGE) {
      const supply = dis[h] + solar[h]
      critServed[h] = Math.min(70, supply)
      flexServed[h] = Math.max(0, supply - critServed[h])
    }
  }
  let soc = 250
  const socs = HOURS.map((h) => {
    soc = soc - dis[h] + charge[h]
    return soc
  })
  return {
    grid_import_kw: HOURS.map((h) =>
      outage && OUTAGE.has(h) ? 0 : critServed[h] + flexServed[h] + ev[h] + charge[h] - solar[h],
    ),
    solar_used_kw: [...solar],
    solar_curtailed_kw: HOURS.map(() => 0),
    battery_charge_kw: charge,
    battery_discharge_kw: dis,
    battery_soc_kwh: socs,
    ev_charge_kw: ev,
    critical_served_kw: critServed,
    flexible_served_kw: flexServed,
    critical_unserved_kw: HOURS.map((h) => crit[h] - critServed[h]),
    flexible_unserved_kw: HOURS.map((h) => flex[h] - flexServed[h]),
    ev_unserved_kwh: 0,
    terminal_soc_shortfall_kwh: finalRecharge || !outage ? 0 : 250,
  }
}

const cmp = (baseline: number, optimized: number, lowerIsBetter = true) => ({
  baseline,
  optimized,
  absolute_change: optimized - baseline,
  improvement_percent:
    baseline === 0 ? null : ((lowerIsBetter ? baseline - optimized : optimized - baseline) / Math.abs(baseline)) * 100,
  verdict:
    Math.abs(optimized - baseline) < 1e-9 ? 'unchanged' : (optimized < baseline) === lowerIsBetter ? 'improved' : 'worsened',
})

function metrics(criticalUnserved: number, flexibleUnserved: number, finalSoc: number, shortfall: number, outage: boolean) {
  const lossHours = criticalUnserved > 0 ? 1 : 0
  const status = criticalUnserved > 0 ? 'critical_load_at_risk' : flexibleUnserved > 0 ? 'critical_load_protected' : 'fully_served'
  return {
    resilience_status: status,
    unserved_critical_energy_kwh: criticalUnserved,
    unserved_flexible_energy_kwh: flexibleUnserved,
    ev_unserved_energy_kwh: 0,
    total_unserved_energy_kwh: criticalUnserved + flexibleUnserved,
    critical_load_served_percentage: (100 * (1680 - criticalUnserved)) / 1680,
    flexible_load_served_percentage: (100 * (3120 - flexibleUnserved)) / 3120,
    total_load_served_percentage: (100 * (4920 - criticalUnserved - flexibleUnserved)) / 4920,
    critical_load_reliability: (24 - lossHours) / 24,
    critical_loss_of_load_hours: lossHours,
    battery_energy_delivered_kwh: outage ? 250 : 0,
    battery_energy_delivered_during_outages_kwh: outage ? 250 : 0,
    solar_energy_used_during_outages_kwh: 0,
    battery_final_soc_kwh: finalSoc,
    terminal_soc_shortfall_kwh: shortfall,
    unserved_energy_penalty_inr: 200 * criticalUnserved + 20 * flexibleUnserved,
  }
}

type Schedule = ReturnType<typeof schedule>
type Economics = { total_billed_cost_inr: number; peak_grid_demand_kw: number; carbon_emissions_kg: number; solar_share_of_consumption: number; battery_equivalent_full_cycles: number }

/**
 * Whole-day metrics. Energy totals come from the schedule itself; the bill is split into an
 * energy charge and a demand charge (15 INR/kW x peak) that add up to it, and battery wear is
 * the operating cost minus the bill, so the cost arithmetic holds as it does in the backend.
 */
function totals(s: Schedule, operating: number, economics: Economics) {
  const add = (values: number[]) => values.reduce((a, b) => a + b, 0)
  const demandCharge = 15 * economics.peak_grid_demand_kw
  return {
    ...economics,
    battery_initial_soc_kwh: 250,
    total_operating_cost_inr: operating,
    energy_cost_inr: economics.total_billed_cost_inr - demandCharge,
    demand_charge_inr: demandCharge,
    total_electricity_cost_inr: economics.total_billed_cost_inr,
    battery_wear_cost_inr: operating - economics.total_billed_cost_inr,
    total_grid_import_kwh: add(s.grid_import_kw),
    total_solar_generation_kwh: add(s.solar_used_kw) + add(s.solar_curtailed_kw),
    solar_utilized_kwh: add(s.solar_used_kw),
    solar_curtailed_kwh: add(s.solar_curtailed_kw),
    renewable_self_consumption_ratio: 1,
    battery_charged_kwh: add(s.battery_charge_kw),
    battery_discharged_kwh: add(s.battery_discharge_kw),
    battery_final_soc_kwh: s.battery_soc_kwh[23],
    ev_energy_delivered_kwh: add(s.ev_charge_kw),
    carbon_penalty_inr: 2 * economics.carbon_emissions_kg,
    objective_value_inr: operating + 2 * economics.carbon_emissions_kg,
  }
}

/** "outage": the scenario described above. "normal": the same campus with the grid up all day. */
export function makeResilienceRun(mode: 'outage' | 'normal' = 'outage'): OptimizationRunResponse {
  const outage = mode === 'outage'
  const baseline = schedule({ 18: 100, 19: 100, 20: 50 }, outage, false)
  const optimized = schedule({ 18: 90, 19: 90, 20: 70 }, outage, true)
  const b = outage ? metrics(20, 330, 0, 250, true) : metrics(0, 0, 250, 0, false)
  const o = outage ? metrics(0, 350, 250, 0, true) : metrics(0, 0, 250, 0, false)
  // Whole-day economics (arbitrary test numbers). Cycles match the schedules: the baseline
  // discharges 250 kWh, the optimized schedule discharges 250 and recharges 250, on 500 kWh.
  const economics = outage
    ? {
        baseline: { total_billed_cost_inr: 28_000, peak_grid_demand_kw: 300, carbon_emissions_kg: 2_000, solar_share_of_consumption: 0.3, battery_equivalent_full_cycles: 0.25 },
        optimized: { total_billed_cost_inr: 28_600, peak_grid_demand_kw: 283.3, carbon_emissions_kg: 2_050, solar_share_of_consumption: 0.29, battery_equivalent_full_cycles: 0.5 },
      }
    : {
        baseline: { total_billed_cost_inr: 29_000, peak_grid_demand_kw: 300, carbon_emissions_kg: 2_100, solar_share_of_consumption: 0.3, battery_equivalent_full_cycles: 0 },
        optimized: { total_billed_cost_inr: 28_000, peak_grid_demand_kw: 299.999999, carbon_emissions_kg: 2_100, solar_share_of_consumption: 0.3, battery_equivalent_full_cycles: 0 },
      }
  const scenario = {
    ...testScenario,
    name: outage ? 'B - Evening test outage' : 'A - Normal test day',
    battery: { ...testScenario.battery, min_soc_fraction: 0, initial_soc_fraction: 0.5 },
    grid: { ...testScenario.grid, availability: HOURS.map((h) => !(outage && OUTAGE.has(h))) },
    resilience: { ...testScenario.resilience, allow_load_shedding: true },
  }
  return {
    scenario_name: scenario.name,
    scenario,
    weights: { energy_cost_weight: 1, demand_charge_weight: 1, carbon_price_inr_per_kg: 2 },
    baseline_schedule: baseline,
    optimized_schedule: optimized,
    baseline_metrics: totals(baseline, 30_000, economics.baseline),
    optimized_metrics: totals(optimized, outage ? 30_500 : 29_000, economics.optimized),
    improvement: {
      total_billed_cost_inr: cmp(economics.baseline.total_billed_cost_inr, economics.optimized.total_billed_cost_inr),
      // Normal mode reproduces preset E's solver noise: a 0.000001 kW change the backend calls "improved".
      peak_grid_demand_kw: cmp(economics.baseline.peak_grid_demand_kw, economics.optimized.peak_grid_demand_kw),
      carbon_emissions_kg: cmp(economics.baseline.carbon_emissions_kg, economics.optimized.carbon_emissions_kg),
      solar_share_of_consumption: cmp(economics.baseline.solar_share_of_consumption, economics.optimized.solar_share_of_consumption, false),
      unserved_critical_energy_kwh: cmp(b.unserved_critical_energy_kwh, o.unserved_critical_energy_kwh),
      unserved_flexible_energy_kwh: cmp(b.unserved_flexible_energy_kwh, o.unserved_flexible_energy_kwh),
      ev_unserved_energy_kwh: cmp(0, 0),
      total_operating_cost_inr: cmp(30_000, outage ? 30_500 : 29_000),
      unserved_energy_penalty_inr: cmp(b.unserved_energy_penalty_inr, o.unserved_energy_penalty_inr),
    },
    resilience: {
      scenario: {
        load_shedding_allowed: true,
        outage_hours: outage ? 3 : 0,
        grid_available_hours: outage ? 21 : 24,
        outage_hour_indices: outage ? [18, 19, 20] : [],
        solar_generation_forecast_kwh: 1200,
        solar_generation_available_kwh: 1200,
        critical_load_fraction: 0.35,
        critical_demand_kwh: 1680,
        flexible_demand_kwh: 3120,
        ev_required_energy_kwh: 120,
        total_load_kwh: 4920,
      },
      baseline: b,
      optimized: o,
    },
    baseline_feasible: true,
    baseline_violations: [],
    validation: { optimized_schedule_valid: true, baseline_valid: true, baseline_violations: [], tolerance: 1e-5, checks: ['x'] },
    solver: {
      status: 'optimal',
      proven_optimal: true,
      method: 'lexicographic',
      message: 'Optimal',
      objective_value: 31_000,
      mip_gap: 0,
      solve_time_ms: 120,
      num_variables: 220,
      num_binary_variables: 24,
      num_constraints: 125,
      terminal_soc_floor_kwh: 250,
      priority_stages: [
        { name: 'critical_load', status: 'optimal', objective_value: 0, solve_time_ms: 30 },
        { name: 'non_critical_load', status: 'optimal', objective_value: outage ? 350 : 0, solve_time_ms: 30 },
        { name: 'end_of_day_battery', status: 'optimal', objective_value: 0, solve_time_ms: 30 },
        { name: 'economic', status: 'optimal', objective_value: 31_000, solve_time_ms: 30 },
      ],
    },
    assumptions: [
      {
        name: 'unserved_critical_penalty_inr_per_kwh',
        value: 200,
        unit: 'INR per kWh of critical load not served',
        kind: 'resilience_assumption',
        description: 'Test: not a market price.',
      },
      {
        name: 'perfect_foresight',
        value: null,
        unit: '-',
        kind: 'resilience_assumption',
        description: 'Test foresight text: the optimizer knows the outage in advance.',
      },
    ],
    execution_time_ms: 135,
    warnings: outage
      ? [
          'Test warning: flexible demand is curtailed.',
          "The optimized schedule is 2.14% worse than the baseline on 'total_billed_cost_inr' (baseline 2.8e+04, optimized 2.86e+04). Test trade-off.",
        ]
      : [],
  } as unknown as OptimizationRunResponse
}
