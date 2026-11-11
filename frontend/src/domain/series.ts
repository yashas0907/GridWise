import type { CampusScenario, OptimizationRunResponse } from '../api/types'

/** One hour of the day, ready for charts. Every value comes from the backend response. */
export interface HourRow {
  hour: number
  /** Centre of the hour on a 0-24 axis, so hourly averages sit in the middle of their slot. */
  x: number
  demandKw: number
  solarForecastKw: number
  solarAvailableKw: number
  tariffInrPerKwh: number
  carbonKgPerKwh: number
  gridAvailable: boolean
  gridOptimizedKw: number | null
  gridBaselineKw: number | null
}

export function buildDayRows(
  scenario: CampusScenario,
  run?: OptimizationRunResponse | null,
): HourRow[] {
  const multiplier = scenario.solar_multiplier ?? []
  const availability = scenario.grid?.availability ?? []
  return scenario.building_demand_kw.map((demand, hour) => {
    const forecast = scenario.solar_generation_kw[hour]
    return {
      hour,
      x: hour + 0.5,
      demandKw: demand,
      solarForecastKw: forecast,
      solarAvailableKw: forecast * (multiplier[hour] ?? 1),
      tariffInrPerKwh: scenario.tariff_inr_per_kwh[hour],
      carbonKgPerKwh: scenario.grid_carbon_kg_per_kwh[hour],
      gridAvailable: availability[hour] ?? true,
      gridOptimizedKw: run ? run.optimized_schedule.grid_import_kw[hour] : null,
      gridBaselineKw: run ? run.baseline_schedule.grid_import_kw[hour] : null,
    }
  })
}

export function outageHours(scenario: CampusScenario): number[] {
  return (scenario.grid?.availability ?? [])
    .map((available, hour) => (available ? -1 : hour))
    .filter((hour) => hour >= 0)
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
}
