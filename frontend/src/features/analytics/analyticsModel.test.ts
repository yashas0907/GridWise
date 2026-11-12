import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse, PresetSummary } from '../../api/types'
import { makeResilienceRun, resiliencePresets } from '../../test/resilienceFixture'
import { csvCell, safeFileName, toCsv } from '../shared/download'
import {
  billPerKwhServed,
  carbonCheck,
  costStack,
  demandChargeCheck,
  energyCostCheck,
  energyServed,
  energyTotals,
  formatUnit,
  hourlyCostAndCarbon,
  hourlyScheduleCsv,
  matrixRow,
  metricComparisonCsv,
  peakHour,
  rawJson,
  resilienceRows,
  scenarioMatrixCsv,
  SCOPE_LABEL,
  shownVerdict,
  TIME_STEP_HOURS,
} from './analyticsModel'

const outage = makeResilienceRun('outage')
const normal = makeResilienceRun('normal')

/** A run whose energy and carbon totals are the exact hourly sums, as the backend computes them. */
function consistent(run: OptimizationRunResponse): OptimizationRunResponse {
  const total = (grid: number[], factor: number[]) => grid.reduce((acc, kw, h) => acc + kw * factor[h] * TIME_STEP_HOURS, 0)
  const peak = (grid: number[]) => Math.max(...grid)
  const rate = run.scenario.billing.demand_charge_inr_per_kw
  const metrics = (grid: number[], base: OptimizationRunResponse['baseline_metrics']) => {
    const energy = total(grid, run.scenario.tariff_inr_per_kwh)
    const demand = rate * peak(grid)
    return {
      ...base,
      energy_cost_inr: energy,
      demand_charge_inr: demand,
      total_billed_cost_inr: energy + demand,
      battery_wear_cost_inr: 123.5,
      total_operating_cost_inr: energy + demand + 123.5,
      carbon_emissions_kg: total(grid, run.scenario.grid_carbon_kg_per_kwh),
      peak_grid_demand_kw: peak(grid),
      ev_energy_delivered_kwh: 120,
    }
  }
  return {
    ...run,
    baseline_metrics: metrics(run.baseline_schedule.grid_import_kw, run.baseline_metrics),
    optimized_metrics: metrics(run.optimized_schedule.grid_import_kw, run.optimized_metrics),
  } as OptimizationRunResponse
}

describe('scope', () => {
  it('states that this is simulated scenario analytics, not history', () => {
    expect(SCOPE_LABEL).toBe('Scenario analytics: five simulated 24-hour presets solved by the optimizer. Not historical or measured data.')
  })
})

describe('hourly cost and carbon', () => {
  const run = consistent(outage)

  it('multiplies grid import by the hour’s tariff and carbon intensity, over a 1-hour step', () => {
    const rows = hourlyCostAndCarbon(run)
    expect(rows).toHaveLength(24)
    for (const row of rows) {
      const grid = run.optimized_schedule.grid_import_kw[row.hour]
      expect(row.optimizedCostInr).toBe(grid * run.scenario.tariff_inr_per_kwh[row.hour] * 1)
      expect(row.optimizedCarbonKg).toBe(grid * run.scenario.grid_carbon_kg_per_kwh[row.hour] * 1)
    }
    // In an outage hour the grid supplies nothing, so the hour costs and emits nothing.
    expect(rows[18]).toMatchObject({ gridAvailable: false, optimizedCostInr: 0, optimizedCarbonKg: 0 })
  })

  it('sums to the backend’s energy charge and emissions, and reports a mismatch if not', () => {
    for (const view of ['baseline', 'optimized'] as const) {
      expect(energyCostCheck(run, view).matches).toBe(true)
      expect(carbonCheck(run, view).matches).toBe(true)
    }
    const off = { ...run, optimized_metrics: { ...run.optimized_metrics, energy_cost_inr: run.optimized_metrics.energy_cost_inr + 5 } } as OptimizationRunResponse
    expect(energyCostCheck(off, 'optimized')).toMatchObject({ matches: false })
  })

  it('finds the peak hour, and the demand charge is the rate times that peak', () => {
    const peak = peakHour(run, 'optimized')
    expect(peak.kw).toBe(Math.max(...run.optimized_schedule.grid_import_kw))
    expect(run.optimized_schedule.grid_import_kw[peak.hour]).toBe(peak.kw)
    expect(demandChargeCheck(run, 'optimized')).toMatchObject({ rate: 15, peakKw: peak.kw, matches: true })
  })
})

describe('cost stack', () => {
  it('adds energy and demand charges to the bill, and wear to the operating cost', () => {
    const stack = costStack(consistent(outage), 'baseline')
    expect(stack.energyCharge + stack.demandCharge).toBeCloseTo(stack.bill)
    expect(stack.bill + stack.wear).toBeCloseTo(stack.operating)
    expect(stack).toMatchObject({ billAddsUp: true, operatingAddsUp: true })
    const broken = { ...outage, baseline_metrics: { ...outage.baseline_metrics, energy_cost_inr: 1, demand_charge_inr: 1, battery_wear_cost_inr: 1 } } as OptimizationRunResponse
    expect(costStack(broken, 'baseline').billAddsUp).toBe(false)
  })
})

describe('energy served and billed cost per kWh served', () => {
  it('adds building load served and EV energy, matching the backend’s total-load percentage', () => {
    const served = energyServed(outage, 'optimized')
    // 24 h x 200 kW building demand, minus the 350 kWh of flexible load shed, plus 120 kWh EV.
    expect(served.buildingKwh).toBeCloseTo(4800 - 350)
    expect(served.evKwh).toBe(120)
    expect(served.totalKwh).toBeCloseTo(4570)
    expect(served.totalLoadKwh).toBe(4920)
    expect(served.servedPercent).toBeCloseTo(outage.resilience.optimized.total_load_served_percentage)
  })

  it('divides the bill by energy served, and is unavailable instead of infinite', () => {
    expect(billPerKwhServed(outage, 'optimized')).toBeCloseTo(28_600 / 4570)
    const nothing = {
      ...outage,
      optimized_schedule: { ...outage.optimized_schedule, critical_served_kw: Array(24).fill(0), flexible_served_kw: Array(24).fill(0) },
      optimized_metrics: { ...outage.optimized_metrics, ev_energy_delivered_kwh: 0 },
    } as OptimizationRunResponse
    expect(billPerKwhServed(nothing, 'optimized')).toBeNull()
    const noBill = { ...outage, optimized_metrics: { ...outage.optimized_metrics, total_billed_cost_inr: Number.NaN } } as OptimizationRunResponse
    expect(billPerKwhServed(noBill, 'optimized')).toBeNull()
  })

  it('lists the daily totals from backend fields, building energy from the schedule', () => {
    const totals = Object.fromEntries(energyTotals(outage).map((row) => [row.label, row]))
    expect(totals['Building energy served']).toMatchObject({ optimized: 4450 })
    expect(totals['EV energy delivered'].source).toBe('ev_energy_delivered_kwh')
    expect(Object.keys(totals)).toEqual([
      'Grid energy imported', 'Solar energy used', 'Battery energy discharged', 'Battery energy charged', 'Building energy served', 'EV energy delivered',
    ])
  })

  it('reports every resilience figure with the direction that counts as better', () => {
    const rows = Object.fromEntries(resilienceRows(outage).map((row) => [row.label, row]))
    expect(rows['Critical load served']).toMatchObject({ baseline: outage.resilience.baseline.critical_load_served_percentage, direction: 'higher' })
    expect(rows['Critical load reliability'].optimized).toBeCloseTo(100)
    expect(rows['Flexible energy unserved']).toMatchObject({ baseline: 330, optimized: 350, direction: 'lower' })
    expect(rows['Shortfall against end-of-day requirement']).toMatchObject({ baseline: 250, optimized: 0 })
    expect(formatUnit(null, 'kWh')).toBe('—')
    expect(formatUnit(12.34, '%')).toBe('12.3%')
  })
})

// Five presets in backend order (A-E), built from the fixture.
const five: Array<{ preset: PresetSummary; run: OptimizationRunResponse }> = [
  { preset: resiliencePresets[0], run: normal },
  { preset: resiliencePresets[1], run: outage },
  { preset: resiliencePresets[2], run: { ...outage, baseline_feasible: false } as OptimizationRunResponse },
  { preset: { ...resiliencePresets[0], id: 'solar_disruption', name: 'D - Solar test' }, run: normal },
  { preset: { ...resiliencePresets[1], id: 'combined_extreme_stress', name: 'E - Combined test' }, run: outage },
]

describe('five-preset matrix', () => {
  const rows = five.map(({ preset, run }) => matrixRow(preset, run))

  it('keeps the given A–E order and never ranks by bill', () => {
    expect(rows.map((row) => row.letter)).toEqual(['A', 'B', 'C', 'D', 'E'])
    const bills = rows.map((row) => row.cells.optimized.bill)
    expect(bills).not.toEqual([...bills].sort((a, b) => a - b))
  })

  it('shows each schedule’s bill with the energy it served and the bill per kWh', () => {
    const b = rows[1].cells
    expect(b.optimized).toMatchObject({ bill: 28_600, terminalShortfallKwh: 0 })
    expect(b.optimized.servedKwh).toBeCloseTo(4570)
    expect(b.optimized.billPerKwh).toBeCloseTo(28_600 / 4570)
    expect(b.baseline.terminalShortfallKwh).toBe(250)
  })

  it('flags battery shortfalls and an infeasible baseline', () => {
    expect(rows[0]).toMatchObject({ baselineShortfall: false, baselineInfeasible: false })
    expect(rows[1]).toMatchObject({ baselineShortfall: true, optimizedShortfall: false, baselineInfeasible: false })
    expect(rows[2].baselineInfeasible).toBe(true)
  })

  it('keeps worse results worse and reads solver noise as "unchanged"', () => {
    expect(rows[1].verdicts).toMatchObject({ bill: 'worsened', carbon: 'worsened', peak: 'improved', unservedFlexible: 'worsened', unservedCritical: 'improved' })
    // Normal fixture: 300 kW -> 299.999999 kW, which the backend calls "improved".
    expect(normal.improvement.peak_grid_demand_kw.verdict).toBe('improved')
    expect(rows[0].verdicts.peak).toBe('unchanged')
    expect(shownVerdict(null)).toBe('unavailable')
  })
})

describe('CSV exports', () => {
  const at = '2026-11-12T10:00:00.000Z'

  it('writes 24 hourly rows per schedule at raw backend precision', () => {
    const rows = hourlyScheduleCsv('evening_grid_failure', outage, at)
    expect(rows).toHaveLength(1 + 48)
    expect(rows[0]).toContain('battery_soc_kwh_end_of_hour')
    expect(rows[0].at(-2)).toBe('data_source')
    expect(rows[0].at(-1)).toBe('exported_at_browser_time')
    const optimized21 = rows.find((row) => row[2] === 'optimized' && row[3] === 21)!
    expect(csvCell(optimized21[11])).toBe(String(250 / 3)) // battery_charge_kw, not rounded
    expect(rows.slice(1).every((row) => row[0] === 'evening_grid_failure' && row.at(-2) === 'simulated' && row.at(-1) === at)).toBe(true)
    expect(rows.filter((row) => row[2] === 'baseline')).toHaveLength(24)
  })

  it('lists every improvement metric with units, and leaves a missing comparison empty', () => {
    const run = { ...outage, improvement: { ...outage.improvement, renewable_self_consumption_ratio: null } } as unknown as OptimizationRunResponse
    const rows = metricComparisonCsv('evening_grid_failure', run, at)
    expect(rows).toHaveLength(1 + Object.keys(run.improvement).length)
    const bill = rows.find((row) => row[2] === 'total_billed_cost_inr')!
    expect(bill.slice(3, 9)).toEqual(['INR', 28_000, 28_600, 600, bill[7], 'worsened'])
    const missing = rows.find((row) => row[2] === 'renewable_self_consumption_ratio')!
    expect(missing.slice(4, 9).map(csvCell)).toEqual(['', '', '', '', 'unavailable'])
  })

  it('writes two rows per preset in the matrix, with derived columns named as derived', () => {
    const rows = scenarioMatrixCsv(five.map(({ preset, run }) => matrixRow(preset, run)), at)
    expect(rows).toHaveLength(1 + 10)
    expect(rows[0]).toContain('energy_served_kwh_derived')
    expect(rows[0]).toContain('billed_cost_per_kwh_served_inr_derived')
    expect(rows.slice(1).map((row) => `${row[0]}:${row[2]}`).slice(0, 4)).toEqual([
      'normal_day:baseline', 'normal_day:optimized', 'evening_grid_failure:baseline', 'evening_grid_failure:optimized',
    ])
  })

  it('escapes commas, quotes and line breaks, and never turns missing values into 0', () => {
    expect(csvCell('A - Normal, campus "day"\nline')).toBe('"A - Normal, campus ""day""\nline"')
    expect(csvCell(null)).toBe('')
    expect(csvCell(undefined)).toBe('')
    expect(csvCell(Number.NaN)).toBe('')
    expect(csvCell(0)).toBe('0')
    expect(csvCell(0.1 + 0.2)).toBe('0.30000000000000004')
    expect(csvCell(false)).toBe('false')
    expect(toCsv([['a', 1], ['b,c', null]])).toBe('a,1\r\n"b,c",\r\n')
    expect(safeFileName('gridwise evening/../x.csv')).toBe('gridwise-evening-..-x.csv')
  })

  it('exports the raw response unchanged', () => {
    const text = rawJson(outage)
    expect(JSON.parse(text)).toEqual(outage)
    expect(Object.keys(JSON.parse(text))).toEqual(Object.keys(outage))
  })
})
