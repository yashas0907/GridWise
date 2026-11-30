import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../api/types'
import { isNegligibleChange } from '../design'
import { makeResilienceRun } from '../test/resilienceFixture'
import { formatClockTime } from './format'
import { billNote, classifyWarnings, energyBalanceRows, performanceKpis, terminalShortfalls } from './performance'
import { twinHour } from './twin'

const outage = makeResilienceRun('outage')
const normal = makeResilienceRun('normal')
const byKey = (run: OptimizationRunResponse) => Object.fromEntries(performanceKpis(run).map((kpi) => [kpi.key, kpi]))

describe('performanceKpis', () => {
  it('reads the five headline fields of both schedules, in order', () => {
    const kpis = performanceKpis(outage)
    expect(kpis.map((k) => [k.label, k.field])).toEqual([
      ['Electricity bill', 'total_billed_cost_inr'],
      ['Peak grid use', 'peak_grid_demand_kw'],
      ['Carbon emissions', 'carbon_emissions_kg'],
      ['Powered by solar', 'solar_share_of_consumption'],
      ['Battery use', 'battery_equivalent_full_cycles'],
    ])
    const k = byKey(outage)
    expect(k.bill).toMatchObject({ value: '₹28,600', baseline: '₹28,000' })
    expect(k.peak).toMatchObject({ value: '283.3', unit: 'kW', baseline: '300.0 kW' })
    expect(k.carbon).toMatchObject({ value: '2,050', unit: 'kg CO₂e', baseline: '2,000 kg CO₂e' })
    expect(k.solarShare).toMatchObject({ value: '29.0%', baseline: '30.0%' })
    expect(k.cycles).toMatchObject({ value: '0.50', baseline: '0.25 cycles' })
  })

  it('uses the backend verdicts, including unfavourable ones', () => {
    const k = byKey(outage)
    expect(k.bill.comparison?.verdict).toBe('worsened')
    expect(k.carbon.comparison?.verdict).toBe('worsened')
    expect(k.peak.comparison?.verdict).toBe('improved')
  })

  it('shows the solar share change in percentage points, with the backend verdict', () => {
    const share = byKey(outage).solarShare
    expect(share.display).toBe('absolute')
    expect(share.comparison).toMatchObject({ baseline: 30, verdict: 'worsened' })
    expect(share.comparison?.absolute_change).toBeCloseTo(-1)
    expect(share.formatAbsolute?.(1)).toBe('1.0 pts')
  })

  it('gives battery cycles no good/bad verdict, only the change', () => {
    const cycles = byKey(outage).cycles
    expect(cycles.comparison).toBeNull()
    expect(cycles.neutralChange).toBe('+0.25 cycles (neither good nor bad)')
    expect(byKey(normal).cycles.neutralChange).toBe('Same as without GridWise')
  })

  it('labels assumption-driven values with the backend assumption', () => {
    const run = {
      ...outage,
      assumptions: [
        { name: 'demand_charge_inr_per_kw', value: 15, unit: 'INR per kW', kind: 'billing_assumption', description: 'Demand text.' },
        { name: 'battery_wear_cost_inr_per_kwh', value: 3, unit: 'INR per kWh', kind: 'cost_assumption', description: 'Wear text.' },
        { name: 'scenario_data', value: null, unit: '-', kind: 'scenario_data', description: 'Synthetic data text.' },
      ],
    } as OptimizationRunResponse
    const k = byKey(run)
    expect(k.bill.assumption).toEqual({ title: 'Includes a peak charge of ₹15 for every kW of the day’s peak grid use', description: 'Demand text.' })
    expect(k.cycles.assumption?.title).toBe('Each kWh through the battery is costed at ₹3 for wear and tear')
    expect(k.carbon.assumption?.description).toBe('Synthetic data text.')
    expect(k.peak.assumption).toBeUndefined()
    expect(k.solarShare.assumption).toBeUndefined()
  })

  it('treats the solver-noise peak change as a change too small to show', () => {
    const peak = byKey(normal).peak
    // The backend calls a 0.000001 kW change "improved"; the display must not.
    expect(peak.comparison?.verdict).toBe('improved')
    expect(isNegligibleChange(peak.comparison!, peak.display, peak.formatAbsolute)).toBe(true)
    expect(isNegligibleChange(byKey(outage).peak.comparison!, 'percent')).toBe(false)
  })

  it('shows unavailable values as null, never as a number', () => {
    const missing = {
      ...outage,
      optimized_metrics: { ...outage.optimized_metrics, solar_share_of_consumption: null, peak_grid_demand_kw: Number.NaN },
    } as unknown as OptimizationRunResponse
    const k = byKey(missing)
    expect(k.solarShare.value).toBeNull()
    expect(k.solarShare.comparison).toBeNull()
    expect(k.peak.value).toBeNull()
  })
})

describe('the bill note about battery energy', () => {
  it('explains that a lower baseline bill used battery energy it did not replace', () => {
    expect(terminalShortfalls(outage)).toEqual({ baseline: 250, optimized: 0 })
    expect(billNote(outage)).toEqual({
      tone: 'caution',
      text: 'Without GridWise, the battery ends the day 250.0 kWh emptier than it must, so part of that lower bill is battery energy borrowed and not replaced.',
    })
    expect(byKey(outage).bill.note).toEqual(billNote(outage))
  })

  it('does not call the baseline bill lower when it is not', () => {
    const cheaper = {
      ...outage,
      optimized_metrics: { ...outage.optimized_metrics, total_billed_cost_inr: 27_000 },
    } as OptimizationRunResponse
    expect(billNote(cheaper)?.text).toBe('Without GridWise, the battery also ends the day 250.0 kWh emptier than it must.')
  })

  it('says nothing when both schedules meet their battery requirement', () => {
    expect(billNote(normal)).toBeUndefined()
  })

  it('flags the optimized schedule if it is the one that ends short', () => {
    const short = {
      ...normal,
      resilience: { ...normal.resilience, optimized: { ...normal.resilience.optimized, terminal_soc_shortfall_kwh: 40 } },
    } as OptimizationRunResponse
    expect(billNote(short)?.text).toBe('With GridWise, the battery ends the day 40.0 kWh emptier than it must.')
  })
})

describe('energyBalanceRows', () => {
  it('reuses the twin transform for every hour, with charging drawn below zero', () => {
    const rows = energyBalanceRows(outage, 'optimized')
    expect(rows).toHaveLength(24)
    for (const row of rows) {
      const t = twinHour(outage, 'optimized', row.hour)
      expect(row.gridKw).toBe(t.grid.importKw)
      expect(row.solarKw).toBe(t.solar.usedKw)
      expect(row.dischargeKw).toBe(t.battery.dischargeKw)
      expect(row.demandKw).toBe(t.totalDemandKw)
      // Supply above zero, minus charging, equals what the campus used: an aggregate balance.
      const supply = (row.gridKw ?? 0) + (row.solarKw ?? 0) + (row.dischargeKw ?? 0)
      const used = (t.critical.servedKw ?? 0) + (t.flexible.servedKw ?? 0) + (t.ev.chargeKw ?? 0)
      expect(supply + (row.chargeKw ?? 0)).toBeCloseTo(used)
    }
    expect(rows[21].chargeKw).toBeCloseTo(-250 / 3)
    expect(rows[18]).toMatchObject({ gridAvailable: false, gridKw: 0, dischargeKw: 90, demandKw: 200, unservedKw: 110 })
    expect(rows[3].unservedKw).toBe(0)
  })

  it('follows the selected schedule', () => {
    expect(energyBalanceRows(outage, 'baseline')[18].dischargeKw).toBe(100)
  })
})

describe('classifyWarnings', () => {
  it('puts operational warnings first and groups the per-metric comparisons', () => {
    const { operational, tradeOffs } = classifyWarnings([
      'CRITICAL LOAD AT RISK: 61.8 kWh of critical demand cannot be served.',
      "The optimized schedule is 0.14% worse than the baseline on 'carbon_emissions_kg' (baseline 5162, optimized 5169).",
      'EV requirement not met: 120.0 kWh will not be delivered by the deadline.',
      "The optimized schedule is 46.41% worse than the baseline on 'battery_wear_cost_inr' (baseline 1081, optimized 1583).",
    ])
    expect(operational).toEqual([
      'CRITICAL LOAD AT RISK: 61.8 kWh of critical demand cannot be served.',
      'EV requirement not met: 120.0 kWh will not be delivered by the deadline.',
    ])
    expect(tradeOffs).toHaveLength(2)
    expect(classifyWarnings([])).toEqual({ operational: [], tradeOffs: [] })
  })
})

describe('formatClockTime', () => {
  it('formats a time this browser recorded, and refuses anything else', () => {
    expect(formatClockTime(new Date(2026, 10, 12, 14, 32, 5).getTime())).toBe('14:32:05')
    expect(formatClockTime(0)).toBe('—')
    expect(formatClockTime(null)).toBe('—')
  })
})
