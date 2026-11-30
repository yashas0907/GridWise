/** The landing story's numbers, checked against responses captured from the live backend. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../../api/types'
import { formatPower } from '../../domain/format'
import { beatAt, blackoutData, dayBeats, revealData } from './story'

const load = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse
const A = load('normal_day')
const C = load('extended_grid_failure')
const IDS = ['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'combined_extreme_stress']

describe('day story', () => {
  it('describes the strongest night charge with its real power and tariff', () => {
    const night = dayBeats(A)[0]
    const s = A.optimized_schedule
    const hours = s.battery_charge_kw.map((kw, h) => ({ kw, h })).filter(({ kw, h }) => kw > 0.05 && h < 8)
    const strongest = hours.reduce((a, b) => (b.kw > a.kw ? b : a))
    expect(night.body).toContain(formatPower(strongest.kw))
    expect(night.body).toContain(`${String(strongest.h).padStart(2, '0')}:00`)
    expect(night.body).toContain(`₹${A.scenario.tariff_inr_per_kwh[strongest.h].toFixed(2)}/kWh`)
    if (A.scenario.tariff_inr_per_kwh[strongest.h] === Math.min(...A.scenario.tariff_inr_per_kwh)) expect(night.body).toContain('cheapest of the day')
  })

  it('only says grid import "holds flat" when every discharging hour is at the peak', () => {
    for (const id of IDS) {
      const run = load(id)
      const evening = dayBeats(run)[2]
      const s = run.optimized_schedule
      const discharging = s.battery_discharge_kw.flatMap((kw, h) => (kw > 0.05 && h >= 12 ? [h] : []))
      const flat = discharging.length > 0 && discharging.every((h) => Math.abs(s.grid_import_kw[h] - run.optimized_metrics.peak_grid_demand_kw) < 0.01 || !run.scenario.grid.availability[h])
      expect(evening.body.includes('so the grid never goes above'), id).toBe(flat)
    }
  })

  it('assigns every hour of the day to exactly one beat', () => {
    const beats = dayBeats(A)
    for (let h = 0; h < 24; h++) expect(beats.filter((b) => h >= b.from && h <= b.to)).toHaveLength(1)
    expect(beatAt(beats, 18).id).toBe('evening')
  })

  it('states the end-of-day battery against the solver requirement', () => {
    const close = dayBeats(A)[3]
    expect(close.body).toContain(`${Math.round(A.optimized_metrics.battery_final_soc_kwh)} kWh`)
    expect(close.body).toContain(`${Math.round(A.solver.terminal_soc_floor_kwh)} kWh`)
  })
})

describe('optimization reveal', () => {
  it('reports each change from the backend metrics, including results that got worse', () => {
    const data = revealData(A)
    const pct = (b: number, o: number) => ((o - b) / b) * 100
    expect(data.changes[0].delta).toBe(`−${Math.abs(pct(A.baseline_metrics.peak_grid_demand_kw, A.optimized_metrics.peak_grid_demand_kw)).toFixed(1)}%`)
    expect(data.changes[1].delta).toBe(`−${Math.abs(pct(A.baseline_metrics.total_billed_cost_inr, A.optimized_metrics.total_billed_cost_inr)).toFixed(1)}%`)
    // Carbon is slightly worse on preset A, and the page says so.
    expect(A.optimized_metrics.carbon_emissions_kg).toBeGreaterThan(A.baseline_metrics.carbon_emissions_kg)
    expect(data.changes[2].delta.startsWith('+')).toBe(true)
    expect(data.changes[2].better).toBe(false)
    expect(data.changes[2].note).toMatch(/higher/i)
    expect(data.optimizedPeak).toBe(A.optimized_metrics.peak_grid_demand_kw)
    expect(data.baseline).toBe(A.baseline_schedule.grid_import_kw)
  })
})

describe('blackout', () => {
  it('reads outage hours from the scenario and sums unserved critical energy to the backend total', () => {
    const data = blackoutData(C)
    expect(data.outage).toEqual(C.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h])))
    expect(data.criticalUnservedByHour.baseline.at(-1)).toBeCloseTo(C.resilience.baseline.unserved_critical_energy_kwh, 6)
    expect(data.criticalUnservedByHour.optimized.at(-1)).toBeCloseTo(C.resilience.optimized.unserved_critical_energy_kwh, 6)
    expect(data.criticalServed.optimized).toBe(C.resilience.optimized.critical_load_served_percentage)
    // The trade-off: more flexible load is shed when critical load is protected.
    expect(data.flexibleUnserved.optimized).toBeGreaterThan(data.flexibleUnserved.baseline)
  })
})
