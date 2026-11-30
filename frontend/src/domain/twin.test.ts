import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../api/types'
import { cardModel } from '../features/twin/cards'
import { makeResilienceRun } from '../test/resilienceFixture'
import { ENERGY_COLORS } from './energy'
import { dayMarkers, flowWidth, maxFlowKw, twinHour, type TwinHour } from './twin'

// Fixture: 200 kW demand = 70 critical + 130 flexible, solar 100 kW 06:00-18:00, EV 40 kW
// 08:00-11:00, outage 18:00-21:00. Optimized discharges 90/90/70 kW, then recharges 250/3 kW.
const run = makeResilienceRun('outage')
const flow = (t: TwinHour, id: string) => t.flows.find((f) => f.id === id)!

describe('twinHour reads one hour of one schedule', () => {
  it('cuts the grid in an outage and shows the battery supplying the bus', () => {
    const t = twinHour(run, 'optimized', 18)
    expect(t.gridAvailable).toBe(false)
    expect(flow(t, 'grid')).toMatchObject({ state: 'disconnected', direction: 'none', kw: 0 })
    expect(flow(t, 'battery')).toMatchObject({ state: 'active', direction: 'toBus', kw: 90, label: 'Battery discharging' })
    expect(t.battery.mode).toBe('discharging')
    expect(t.critical).toMatchObject({ demandKw: 70, servedKw: 70, unservedKw: 0, servedPercent: 100 })
    expect(t.flexible).toMatchObject({ demandKw: 130, servedKw: 20, unservedKw: 110 })
    expect(flow(t, 'critical')).toMatchObject({ direction: 'fromBus', kw: 70, color: ENERGY_COLORS.critical })
  })

  it('flips the battery flow when it charges', () => {
    const t = twinHour(run, 'optimized', 21)
    expect(t.battery.mode).toBe('charging')
    expect(flow(t, 'battery')).toMatchObject({ direction: 'fromBus', label: 'Battery charging' })
    expect(flow(t, 'battery').kw).toBeCloseTo(250 / 3)
    expect(flow(t, 'grid')).toMatchObject({ state: 'active', direction: 'toBus' })
  })

  it('keeps supply equal to use at the bus every hour, in both schedules', () => {
    for (const view of ['optimized', 'baseline'] as const) {
      for (let hour = 0; hour < 24; hour++) {
        expect(twinHour(run, view, hour).bus.residualKw).toBeCloseTo(0, 6)
      }
    }
  })

  it('draws zero flows as idle with no direction', () => {
    const night = twinHour(run, 'optimized', 3)
    expect(flow(night, 'solar')).toMatchObject({ state: 'idle', direction: 'none', kw: 0 })
    expect(flow(night, 'ev')).toMatchObject({ state: 'idle', direction: 'none' })
    expect(flow(night, 'battery')).toMatchObject({ state: 'idle', direction: 'none' })
    expect(night.battery.mode).toBe('idle')
  })

  it('reads the selected schedule, not the other one', () => {
    expect(twinHour(run, 'baseline', 20).critical.unservedKw).toBe(20)
    expect(twinHour(run, 'optimized', 20).critical.unservedKw).toBe(0)
  })

  it('derives SOC at the start of the hour, EV progress and solar availability from the response', () => {
    expect(twinHour(run, 'optimized', 0).battery.socStartKwh).toBe(250)
    const t19 = twinHour(run, 'optimized', 19)
    expect(t19.battery.socStartKwh).toBe(run.optimized_schedule.battery_soc_kwh[18])
    expect(t19.battery.socEndKwh).toBe(run.optimized_schedule.battery_soc_kwh[19])
    expect(twinHour(run, 'optimized', 10).ev).toMatchObject({ deliveredKwh: 120, pluggedIn: true, requiredKwh: 120 })
    // The deadline hour is exclusive.
    expect(twinHour(run, 'optimized', 18).ev.pluggedIn).toBe(false)
    const reduced = { ...run, scenario: { ...run.scenario, solar_multiplier: run.scenario.solar_multiplier.map(() => 0.5) } } as OptimizationRunResponse
    expect(twinHour(reduced, 'optimized', 12).solar).toMatchObject({ forecastKw: 100, multiplier: 0.5, availableKw: 50 })
  })

  it('reports a missing value as unavailable instead of inventing one', () => {
    const broken = {
      ...run,
      optimized_schedule: { ...run.optimized_schedule, grid_import_kw: run.optimized_schedule.grid_import_kw.map((v, h) => (h === 5 ? Number.NaN : v)) },
    } as OptimizationRunResponse
    const t = twinHour(broken, 'optimized', 5)
    expect(t.grid.importKw).toBeNull()
    expect(flow(t, 'grid')).toMatchObject({ state: 'unavailable', direction: 'none' })
    expect(t.bus.residualKw).toBeNull()
    expect(cardModel('grid', t, false).value).toBe('—')
  })
})

describe('flow widths', () => {
  it('scale against the largest flow in either schedule', () => {
    // Largest: grid import at 21:00 optimized = 200 kW demand + 250/3 kW battery charging.
    expect(maxFlowKw(run)).toBeCloseTo(200 + 250 / 3)
  })
  it('are proportional above a visible minimum', () => {
    const range = { min: 2, max: 18 }
    expect(flowWidth(0, 100, range)).toBe(2)
    expect(flowWidth(null, 100, range)).toBe(2)
    expect(flowWidth(100, 100, range)).toBe(18)
    expect(flowWidth(50, 100, range)).toBe(10)
    expect(flowWidth(500, 100, range)).toBe(18)
  })
})

describe('day markers', () => {
  it('mark outage hours, unserved load and battery activity for the shown schedule', () => {
    const baseline = dayMarkers(run, 'baseline')
    expect(baseline.filter((m) => m.outage).map((m) => m.hour)).toEqual([18, 19, 20])
    expect(baseline[20].criticalUnservedKw).toBe(20)
    expect(dayMarkers(run, 'optimized')[20].criticalUnservedKw).toBe(0)
    expect(dayMarkers(run, 'optimized')[21].batteryMode).toBe('charging')
  })
})

describe('node cards', () => {
  it('dim the grid and badge the outage', () => {
    const card = cardModel('grid', twinHour(run, 'optimized', 18), false)
    expect(card).toMatchObject({ dimmed: true, badge: { text: 'Blackout', tone: 'danger' } })
    expect(card.lines[0]).toMatchObject({ text: 'Disconnected', tone: 'danger' })
  })
  it('split load bars into served and unserved shares', () => {
    const card = cardModel('critical', twinHour(run, 'baseline', 20), false)
    expect(card.bar?.[0].fraction).toBeCloseTo(50 / 70)
    expect(card.bar?.[1]).toMatchObject({ color: ENERGY_COLORS.unservedCritical })
    expect(card.bar?.[1].fraction).toBeCloseTo(20 / 70)
    expect(card.lines[1]).toMatchObject({ text: 'Without power: 20.0 kW', tone: 'danger' })
  })
  it('show battery SOC against its limits', () => {
    const card = cardModel('battery', twinHour(run, 'optimized', 18), true)
    // 160 of 500 kWh stored after discharging 90 kW.
    expect(card.value).toBe('32%')
    expect(card.lines.map((l) => l.text)).toEqual(['160 kWh', 'Giving power', '90.0 kW'])
    expect(card.ticks).toEqual([0, 0.9])
  })
})
