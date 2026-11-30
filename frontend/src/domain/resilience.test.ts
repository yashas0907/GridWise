import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../api/types'
import { comparisonRows, LOAD_SERIES, outcomeSentence } from '../features/resilience/model'
import { makeResilienceRun, resiliencePresets } from '../test/resilienceFixture'
import { ENERGY_COLORS } from './energy'
import {
  batteryRows,
  compareValues,
  criticalPowerLowerBound,
  loadServiceRows,
  outageFlags,
  presetFacts,
  spans,
  splitPresetName,
  tradeOffNotes,
} from './resilience'

const run = makeResilienceRun('outage')

describe('hourly transforms read the backend arrays', () => {
  it('builds 24 load-service rows per schedule from the right schedule', () => {
    const optimized = loadServiceRows(run, 'optimized')
    const baseline = loadServiceRows(run, 'baseline')
    expect(optimized).toHaveLength(24)
    expect(optimized[20]).toMatchObject({ criticalServed: 70, criticalUnserved: 0, flexibleServed: 0, flexibleUnserved: 130 })
    expect(baseline[20]).toMatchObject({ criticalServed: 50, criticalUnserved: 20, flexibleUnserved: 130 })
    expect(optimized[20].gridAvailable).toBe(false)
    expect(optimized[17].gridAvailable).toBe(true)
    // Served + unserved always equals the backend's demand split.
    for (const row of [...optimized, ...baseline]) {
      expect(row.criticalServed + row.criticalUnserved).toBeCloseTo(70)
      expect(row.flexibleServed + row.flexibleUnserved).toBeCloseTo(130)
    }
  })

  it('draws discharge upwards and charging downwards, with SOC as reported', () => {
    const rows = batteryRows(run, 'optimized')
    expect(rows[18]).toMatchObject({ dischargeKw: 90, chargeKw: -0, gridImportKw: 0 })
    expect(rows[21].chargeKw).toBeCloseTo(-250 / 3)
    expect(rows[23].socKwh).toBeCloseTo(250)
    expect(rows.map((r) => r.socKwh)).toEqual(run.optimized_schedule.battery_soc_kwh)
  })
})

describe('outage spans', () => {
  it('finds contiguous runs, including one at the end of the day', () => {
    expect(spans([false, true, true, false, true])).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 5 },
    ])
    expect(spans([false, false])).toEqual([])
    expect(spans(outageFlags(run.scenario))).toEqual([{ start: 18, end: 21 }])
  })
})

describe('preset facts come only from the preset summary', () => {
  it('describes outage and solar changes', () => {
    expect(presetFacts(resiliencePresets[0])).toEqual({ outage: 'No blackout', solar: 'Normal sunshine' })
    expect(presetFacts(resiliencePresets[1]).outage).toBe('3 h blackout, 18:00–21:00')
    expect(presetFacts(resiliencePresets[2]).solar).toBe('30% less sun than expected, 10:00–13:00')
    expect(
      presetFacts({ ...resiliencePresets[2], solar_multiplier: 0.6, solar_multiplier_hours: Array.from({ length: 24 }, (_, h) => h) }).solar,
    ).toBe('40% less sun than expected, all day')
  })
  it('splits lettered names and leaves others alone', () => {
    expect(splitPresetName('C - Extended grid failure')).toEqual({ letter: 'C', title: 'Extended grid failure' })
    expect(splitPresetName('Custom day')).toEqual({ letter: null, title: 'Custom day' })
  })
})

describe('physical lower bound on critical shortfall', () => {
  it('is zero when solar plus battery power can cover critical demand in every outage hour', () => {
    expect(criticalPowerLowerBound(run)).toEqual({ kwh: 0, hours: [] })
  })
  it('sums the power gap when the battery power limit is too small', () => {
    const weak = {
      ...run,
      scenario: { ...run.scenario, battery: { ...run.scenario.battery, max_discharge_kw: 50 } },
    } as OptimizationRunResponse
    // 70 kW critical demand, no solar after 18:00, 50 kW battery: 20 kWh short in each of 3 hours.
    expect(criticalPowerLowerBound(weak)).toEqual({ kwh: 60, hours: [18, 19, 20] })
  })
  it('ignores hours with the grid available', () => {
    expect(criticalPowerLowerBound(makeResilienceRun('normal')).kwh).toBe(0)
  })
})

describe('compareValues', () => {
  it('applies the stated direction and tolerance', () => {
    expect(compareValues(98.8, 100, 'higher').verdict).toBe('improved')
    expect(compareValues(98.8, 100, 'lower').verdict).toBe('worsened')
    expect(compareValues(100, 100 + 1e-9, 'higher').verdict).toBe('unchanged')
    expect(compareValues(0, 250, 'neutral')).toEqual({ baseline: 0, optimized: 250, delta: 250, verdict: 'neutral' })
    expect(compareValues(null, 5, 'higher')).toMatchObject({ delta: null, verdict: 'neutral' })
  })
})

describe('trade-off notes state measured differences only', () => {
  it('reports the critical gain, the flexible cost, equal totals, battery and cost', () => {
    const notes = tradeOffNotes(run).join(' ')
    expect(notes).toContain('GridWise loses 20.0 kWh less essential power')
    expect(notes).toContain('pauses 20.0 kWh more of the less urgent use')
    expect(notes).toContain('The total power delivered is the same either way')
    expect(notes).toContain('250.0 kWh more energy left')
    expect(notes).toContain('₹500 higher')
  })
  it('says so when nothing differs in service', () => {
    const normal = makeResilienceRun('normal')
    const notes = tradeOffNotes(normal)
    expect(notes.join(' ')).not.toContain('essential power')
    expect(notes.join(' ')).toContain('₹1,000 lower')
  })
})

describe('Resilience Center model', () => {
  it('stacks served load first and uses the semantic colours', () => {
    expect(LOAD_SERIES.map((s) => s.key)).toEqual(['criticalServed', 'flexibleServed', 'criticalUnserved', 'flexibleUnserved'])
    expect(LOAD_SERIES.map((s) => s.color)).toEqual([
      ENERGY_COLORS.critical,
      ENERGY_COLORS.flexible,
      ENERGY_COLORS.unservedCritical,
      ENERGY_COLORS.unservedFlexible,
    ])
  })

  it('states the outcome, and claims a proven minimum only when the solver proved one', () => {
    expect(outcomeSentence(run)).toBe('Essential buildings keep full power. To make that possible, 350.0 kWh of less urgent use is paused.')
    const atRisk = {
      ...run,
      resilience: {
        ...run.resilience,
        optimized: { ...run.resilience.optimized, resilience_status: 'critical_load_at_risk', unserved_critical_energy_kwh: 61.83 },
      },
    } as OptimizationRunResponse
    expect(outcomeSentence(atRisk)).toContain('61.8 kWh of essential power is lost, the smallest loss')
    const unproven = { ...atRisk, solver: { ...atRisk.solver, proven_optimal: false } } as OptimizationRunResponse
    expect(outcomeSentence(unproven)).toBe('61.8 kWh of essential power is lost.')
    expect(outcomeSentence(makeResilienceRun('normal'))).toContain('Every building and every electric car')
  })

  it('compares every metric with the right verdict and never assumes improvement', () => {
    const rows = Object.fromEntries(comparisonRows(run).map((row) => [row.label, row]))
    expect(rows['Essential power lost']).toMatchObject({ baseline: '20.0 kWh', optimized: '0.0 kWh', change: '−20.0 kWh', verdict: 'improved' })
    expect(rows['Less urgent use paused']).toMatchObject({ change: '+20.0 kWh', verdict: 'worsened' })
    expect(rows['Total running cost']).toMatchObject({ baseline: '₹30,000', optimized: '₹30,500', verdict: 'worsened' })
    expect(rows['Battery left at end of day'].verdict).toBe('neutral')
    expect(rows['Essential power kept on']).toMatchObject({ baseline: '98.8%', optimized: '100.0%', change: '+1.2 pts', verdict: 'improved' })
    // Every change between two percentages is in percentage points.
    expect(rows['Hours with essentials fully on'].change).toMatch(/ pts$/)
    expect(rows['All power needs met']).toMatchObject({ change: '0.0 pts', verdict: 'unchanged' })
    expect(rows['EV charging missed']).toMatchObject({ change: '0.0 kWh', verdict: 'unchanged' })
    expect(rows['Cost of lost power'].assumption?.description).toContain('₹200 per kWh')
  })
})
