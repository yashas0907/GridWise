import { describe, expect, it } from 'vitest'
import { stableStringify } from '../../api/queries'
import { API_BOUNDS, type ApiBound } from '../../api/schema.bounds.gen'
import type { CampusScenario, OptimizationRunResponse } from '../../api/types'
import { testScenario } from '../../test/fixtures'
import { makeResilienceRun } from '../../test/resilienceFixture'
import {
  applyOverrides,
  buildRequest,
  buildScenario,
  changedControls,
  CONTROL_SPECS,
  controlForApiPath,
  controlsFromScenario,
  decodeOverrides,
  defaultHour,
  detailRows,
  encodeOverrides,
  explainSchedule,
  formatControl,
  impactRows,
  inputSummary,
  normalizeOverrides,
  parseBase,
  STUDIO_BASES,
  validateDraft,
  type StudioControls,
} from './studioModel'

// Two bases shaped like the backend's: the default day (shedding off) and preset A (on).
const defaultDay = testScenario as CampusScenario
const presetA = { ...testScenario, name: 'A - Normal campus day', resilience: { ...testScenario.resilience, allow_load_shedding: true } } as CampusScenario
const base = controlsFromScenario(presetA)
const draft = (changes: Partial<StudioControls>) => applyOverrides(base, changes)

describe('UI ranges stay inside the backend’s own limits (API_BOUNDS, generated from OpenAPI)', () => {
  function lowest(bound: ApiBound): [number, boolean] {
    return bound.exclusiveMinimum !== undefined ? [bound.exclusiveMinimum, true] : [bound.minimum ?? -Infinity, false]
  }
  function highest(bound: ApiBound): [number, boolean] {
    return bound.exclusiveMaximum !== undefined ? [bound.exclusiveMaximum, true] : [bound.maximum ?? Infinity, false]
  }

  it('has a backend limit for every control', () => {
    for (const spec of CONTROL_SPECS) expect(API_BOUNDS[spec.api.field], spec.api.field).toBeDefined()
  })

  it.each(CONTROL_SPECS.filter((spec) => spec.kind === 'number').map((spec) => [spec.key, spec] as const))('%s', (_key, spec) => {
    if (spec.kind !== 'number') return
    const bound = API_BOUNDS[spec.api.field]
    if (spec.api.as === 'value') {
      const [lo, loExclusive] = lowest(bound)
      const [hi, hiExclusive] = highest(bound)
      expect(loExclusive ? spec.min > lo : spec.min >= lo).toBe(true)
      expect(hiExclusive ? spec.max < hi : spec.max <= hi).toBe(true)
    } else {
      // A scale factor: every scaled hourly value must stay inside the per-value limits.
      const items = bound.items!
      const [lo, loExclusive] = lowest(items)
      expect(loExclusive ? spec.min > 0 || lo < 0 : spec.min >= 0).toBe(true)
      expect(spec.max).toBeLessThanOrEqual(2)
      expect(items.maximum).toBeGreaterThan(0)
    }
    expect(spec.min).toBeLessThan(spec.max)
    expect(spec.step).toBeGreaterThan(0)
  })

  it('uses the CTO-approved interaction ranges', () => {
    const range = (key: string) => {
      const spec = CONTROL_SPECS.find((s) => s.key === key)
      return spec?.kind === 'number' ? [spec.min, spec.max] : null
    }
    expect(range('batteryCapacity')).toEqual([50, 3200])
    expect(range('chargePower')).toEqual([0, 800])
    expect(range('dischargePower')).toEqual([0, 800])
    expect(range('gridLimit')).toEqual([100, 1500])
    for (const key of ['solarScale', 'demandScale', 'tariffScale', 'carbonScale']) expect(range(key)).toEqual([0.5, 2])
    expect(range('energyWeight')).toEqual([0, 10])
    expect(range('demandWeight')).toEqual([0, 10])
    expect(range('carbonPrice')).toEqual([0, 100])
  })

  it('takes the objective-weight defaults from the backend, not from hand-written numbers', () => {
    expect(base.energyWeight).toBe(API_BOUNDS['OptimizationWeights.energy_cost_weight'].default)
    expect(base.demandWeight).toBe(API_BOUNDS['OptimizationWeights.demand_charge_weight'].default)
    expect(base.carbonPrice).toBe(API_BOUNDS['OptimizationWeights.carbon_price_inr_per_kg'].default)
  })

  it('hides the solver settings and unserved-energy values', () => {
    const fields = CONTROL_SPECS.map((spec) => spec.api.field)
    expect(fields.some((field) => field.startsWith('SolverOptions.'))).toBe(false)
    expect(fields.some((field) => field.includes('penalty'))).toBe(false)
  })
})

describe('both base choices', () => {
  it('read every control from the base scenario', () => {
    expect(controlsFromScenario(presetA)).toMatchObject({ loadShedding: true, batteryCapacity: 500, gridLimit: 600, outageHours: [], solarReductionHours: [] })
    expect(controlsFromScenario(defaultDay).loadShedding).toBe(false)
    expect(STUDIO_BASES.normal_day.request).toEqual({ preset: 'normal_day' })
    expect(STUDIO_BASES.default.request).toEqual({})
    expect(parseBase('default')).toBe('default')
    expect(parseBase('nonsense')).toBeNull()
  })

  it('read outage and reduced-solar hours from a base that has them', () => {
    const stressed = {
      ...presetA,
      grid: { ...presetA.grid, availability: presetA.grid.availability.map((_, h) => h < 10 || h > 12) },
      solar_multiplier: presetA.solar_multiplier.map((_, h) => (h === 14 ? 0.6 : 1)),
    }
    expect(controlsFromScenario(stressed)).toMatchObject({ outageHours: [10, 11, 12], solarReductionHours: [14], solarReductionFactor: 0.6 })
  })
})

describe('building the scenario', () => {
  it('scales the four hourly profiles and leaves an unchanged scale exact', () => {
    const s = buildScenario(presetA, draft({ solarScale: 1.5, demandScale: 0.5, tariffScale: 2, carbonScale: 0.5 }), 'A', [])
    expect(s.solar_generation_kw).toEqual(presetA.solar_generation_kw.map((v) => v * 1.5))
    expect(s.building_demand_kw).toEqual(presetA.building_demand_kw.map((v) => v * 0.5))
    expect(s.tariff_inr_per_kwh).toEqual(presetA.tariff_inr_per_kwh.map((v) => v * 2))
    expect(s.grid_carbon_kg_per_kwh).toEqual(presetA.grid_carbon_kg_per_kwh.map((v) => v * 0.5))
    for (const list of [s.solar_generation_kw, s.building_demand_kw, s.tariff_inr_per_kwh, s.grid_carbon_kg_per_kwh]) expect(list).toHaveLength(24)
    expect(buildScenario(presetA, base, 'A', []).building_demand_kw).toEqual(presetA.building_demand_kw)
  })

  it('turns hour toggles into the 24-value availability and solar multiplier lists', () => {
    const s = buildScenario(presetA, draft({ outageHours: [18, 19, 20], solarReductionHours: [10, 11], solarReductionFactor: 0.4 }), 'A', [])
    expect(s.grid.availability).toEqual(Array.from({ length: 24 }, (_, h) => ![18, 19, 20].includes(h)))
    expect(s.solar_multiplier).toEqual(Array.from({ length: 24 }, (_, h) => ([10, 11].includes(h) ? 0.4 : 1)))
  })

  it('sets every scalar field the controls own and keeps the rest of the base', () => {
    const s = buildScenario(
      presetA,
      draft({ batteryCapacity: 1200, chargePower: 300, initialSoc: 0.6, endOfDayAtLeastInitial: false, evEnergy: 300, evFrom: 7, gridLimit: 450, loadShedding: false, criticalShare: 0.5, demandCharge: 40 }),
      'A - Normal campus day',
      ['batteryCapacity'],
    )
    expect(s.battery).toMatchObject({ capacity_kwh: 1200, max_charge_kw: 300, initial_soc_fraction: 0.6, end_of_day_soc_at_least_initial: false, wear_cost_inr_per_kwh: presetA.battery.wear_cost_inr_per_kwh })
    expect(s.ev).toMatchObject({ required_energy_kwh: 300, available_from_hour: 7 })
    expect(s.grid.max_import_kw).toBe(450)
    expect(s.resilience).toMatchObject({ allow_load_shedding: false, critical_load_fraction: 0.5, unserved_critical_penalty_inr_per_kwh: 200 })
    expect(s.billing.demand_charge_inr_per_kw).toBe(40)
    expect(s.name).toBe('Studio: based on A - Normal campus day')
    expect(s.description).toContain('Changed: Battery capacity.')
  })
})

describe('validation mirrors the backend’s cross-field rules', () => {
  it('accepts the base as it is', () => {
    expect(validateDraft(base, presetA)).toEqual({})
  })
  it('rejects charge limits in the wrong order and a start charge outside them', () => {
    expect(validateDraft(draft({ minSoc: 0.5, maxSoc: 0.5 })).maxSoc).toContain('higher than the minimum')
    expect(validateDraft(draft({ initialSoc: 0.05 })).initialSoc).toContain('must lie between')
  })
  it('rejects an EV window that ends first, or energy it cannot deliver', () => {
    expect(validateDraft(draft({ evFrom: 12, evDeadline: 12 })).evDeadline).toBe('Charging must end after it starts.')
    expect(validateDraft(draft({ evEnergy: 450 })).evEnergy).toBe('450 kWh cannot be delivered in the window: 10 h × 40 kW = 400 kWh.')
  })
  it('rejects baseline windows that end first, and values outside the UI ranges', () => {
    expect(validateDraft(draft({ chargeWindowStart: 6, chargeWindowEnd: 6 })).chargeWindowEnd).toBeDefined()
    expect(validateDraft(draft({ dischargeWindowStart: 22, dischargeWindowEnd: 18 })).dischargeWindowEnd).toBeDefined()
    expect(validateDraft(draft({ batteryCapacity: 10 })).batteryCapacity).toContain('from 50 kWh to 3,200 kWh')
    expect(validateDraft(draft({ gridLimit: Number.NaN })).gridLimit).toBeDefined()
  })
})

describe('changes against the base', () => {
  it('lists only real changes, in display order, and drops values equal to the base', () => {
    const d = draft({ gridLimit: 450, batteryCapacity: 1200, outageHours: [19, 18] })
    expect(changedControls(base, d)).toEqual(['batteryCapacity', 'gridLimit', 'outageHours'])
    expect(normalizeOverrides(base, { gridLimit: 600, batteryCapacity: 1200, outageHours: [] })).toEqual({ batteryCapacity: 1200 })
    expect(changedControls(base, base)).toEqual([])
  })
  it('formats values as people read them', () => {
    expect(formatControl('batteryCapacity', 1200)).toBe('1,200 kWh')
    expect(formatControl('initialSoc', 0.35)).toBe('35%')
    expect(formatControl('outageHours', [18, 19, 20])).toBe('18:00–21:00')
    expect(formatControl('loadShedding', true)).toBe('Allowed')
    expect(formatControl('carbonPrice', 50)).toBe('₹50/kg')
    expect(formatControl('evFrom', 8)).toBe('08:00')
    expect(formatControl('solarScale', 1.5)).toBe('1.50×')
  })
})

describe('the exact request', () => {
  it('sends the base request itself when nothing changed, so it shares the preset’s cache entry', () => {
    expect(buildRequest('normal_day', presetA, base, base)).toEqual({ preset: 'normal_day' })
    const defaults = controlsFromScenario(defaultDay)
    expect(buildRequest('default', defaultDay, defaults, defaults)).toEqual({})
  })

  it('sends the full scenario once a scenario input changed, and never a preset with it', () => {
    const request = buildRequest('normal_day', presetA, base, draft({ batteryCapacity: 1200 }))
    expect(request.preset).toBeUndefined()
    expect(request.scenario?.battery?.capacity_kwh).toBe(1200)
    expect(request.weights).toBeUndefined()
    expect(request.baseline_policy).toBeUndefined()
    // Custom and preset requests have different cache keys, always.
    expect(stableStringify(request)).not.toBe(stableStringify({ preset: 'normal_day' }))
  })

  it('adds weights or baseline windows only when they changed, and keeps the preset when only those changed', () => {
    expect(buildRequest('normal_day', presetA, base, draft({ carbonPrice: 50 }))).toEqual({
      preset: 'normal_day',
      weights: { energy_cost_weight: 1, demand_charge_weight: 1, carbon_price_inr_per_kg: 50 },
    })
    expect(buildRequest('normal_day', presetA, base, draft({ chargeWindowStart: 1 }))).toEqual({
      preset: 'normal_day',
      baseline_policy: { battery_charge_window: { start_hour: 1, end_hour: 6 }, battery_discharge_window: { start_hour: 18, end_hour: 22 } },
    })
  })

  it('maps backend field errors back to the control that set the field', () => {
    expect(controlForApiPath('scenario.battery.capacity_kwh')).toBe('batteryCapacity')
    expect(controlForApiPath('scenario.building_demand_kw.3')).toBe('demandScale')
    expect(controlForApiPath('scenario.ev')).toBe('evEnergy')
    expect(controlForApiPath('weights.carbon_price_inr_per_kg')).toBe('carbonPrice')
    expect(controlForApiPath('solver.time_limit_seconds')).toBeNull()
  })
})

describe('the URL form of a draft', () => {
  it('round-trips the changed controls compactly', () => {
    const overrides = { batteryCapacity: 1200, outageHours: [18, 19, 20], loadShedding: false }
    const text = encodeOverrides(overrides)!
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(text.length).toBeLessThan(120)
    expect(decodeOverrides(text)).toEqual({ overrides, rejected: [] })
    expect(encodeOverrides({})).toBeNull()
  })

  it('drops anything unknown, mistyped or out of range, and reports it', () => {
    const encode = (value: unknown) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    const result = decodeOverrides(encode({ batteryCapacity: 99999, gridLimit: 450, colour: 'red', outageHours: [18, 18, 30], loadShedding: 'yes' }))
    expect(result.overrides).toEqual({ gridLimit: 450 })
    expect(result.rejected).toEqual(['Battery capacity', 'colour', 'Grid outage hours', 'Allow load shedding'])
    expect(decodeOverrides('%%%not-base64').rejected).toEqual(['the changes in this link could not be read'])
    expect(decodeOverrides(encode([1, 2])).rejected).toHaveLength(1)
    expect(decodeOverrides(null)).toEqual({ overrides: {}, rejected: [] })
  })
})

describe('input summary', () => {
  it('reports sums of the inputs only', () => {
    const facts = Object.fromEntries(inputSummary(buildScenario(presetA, draft({ batteryCapacity: 1000 }), 'A', [])).map((f) => [f.label, f.value]))
    expect(facts['Building demand over the day']).toBe('4,800 kWh')
    expect(facts['Solar available over the day']).toBe('1,200 kWh')
    expect(facts['Usable battery energy']).toBe('800 kWh') // 1000 x (0.9 - 0.1)
    expect(facts['Grid outage']).toBe('None')
  })
})

describe('results', () => {
  const outage = makeResilienceRun('outage')
  const normal = makeResilienceRun('normal')

  it('compares the custom run with its base run, both optimized', () => {
    const rows = Object.fromEntries(impactRows(outage, normal).map((row) => [row.label, row]))
    expect(rows['Total billed cost']).toMatchObject({ base: '₹28,000', custom: '₹28,600', change: { verdict: 'worsened' } })
    expect(rows['Peak grid demand'].change.verdict).toBe('improved')
    expect(rows['Battery cycles'].change.verdict).toBe('neutral')
    expect(rows['Solar share of supply']).toMatchObject({ display: 'absolute' })
    expect(rows['Solar share of supply'].formatChange(1)).toBe('1.0 pp')
  })

  it('lists further metrics with the backend’s comparisons', () => {
    const rows = Object.fromEntries(detailRows({ ...outage, baseline_metrics: { ...outage.baseline_metrics, total_grid_import_kwh: 100, solar_utilized_kwh: 1, solar_curtailed_kwh: 0, energy_cost_inr: 1, demand_charge_inr: 1, battery_wear_cost_inr: 1, ev_energy_delivered_kwh: 120 }, optimized_metrics: { ...outage.optimized_metrics, total_grid_import_kwh: 90, solar_utilized_kwh: 1, solar_curtailed_kwh: 0, energy_cost_inr: 1, demand_charge_inr: 1, battery_wear_cost_inr: 1, ev_energy_delivered_kwh: 120 }, improvement: { ...outage.improvement, grid_import_kwh: { baseline: 100, optimized: 90, absolute_change: -10, improvement_percent: 10, verdict: 'improved' }, solar_utilized_kwh: { baseline: 1, optimized: 1, absolute_change: 0, improvement_percent: 0, verdict: 'unchanged' }, energy_cost_inr: { baseline: 1, optimized: 1, absolute_change: 0, improvement_percent: 0, verdict: 'unchanged' }, demand_charge_inr: { baseline: 1, optimized: 1, absolute_change: 0, improvement_percent: 0, verdict: 'unchanged' }, battery_wear_cost_inr: { baseline: 1, optimized: 1, absolute_change: 0, improvement_percent: 0, verdict: 'unchanged' } } } as OptimizationRunResponse).map((row) => [row.label, row]))
    expect(rows['Grid import']).toMatchObject({ baseline: '100 kWh', optimized: '90 kWh', comparison: { verdict: 'improved' } })
    expect(rows['Solar curtailed'].comparison).toBeNull()
    expect(rows['EV energy delivered'].comparison).toBeNull()
  })
})

describe('schedule-based explanation', () => {
  const run = makeResilienceRun('outage')

  it('states only what the schedule values support', () => {
    const text = explainSchedule(run)
    // Peak 300 -> 283.3 kW in the fixture.
    expect(text[0]).toBe('Peak grid demand fell from 300.0 kW in the baseline to 283.3 kW in the optimized schedule.')
    // Optimized: discharges 90+90+70 = 250 kWh in 18-20 at ₹10; recharges 250 kWh in 21-23 at ₹10/₹6/₹6.
    const battery = text.find((s) => s.startsWith('The battery charged'))!
    expect(battery).toContain('charged 250 kWh in 21:00–24:00 at an average tariff of ₹7.33/kWh')
    expect(battery).toContain('discharged 250 kWh in 18:00–21:00 at an average of ₹10.00/kWh')
    expect(battery).toContain('cheaper hours')
    expect(text.some((s) => s.includes('350.0 kWh of flexible demand is shed'))).toBe(true)
    expect(text.some((s) => s.includes('critical demand is not served'))).toBe(false)
  })

  it('says "same" for solver noise, and nothing about cheaper hours when it is not true', () => {
    const noisy = makeResilienceRun('normal')
    expect(explainSchedule(noisy)[0]).toBe('Peak grid demand is the same in both schedules: 300.0 kW.')
    expect(explainSchedule(noisy)).toContain('The optimized schedule does not use the battery.')
    const flatTariff = { ...run, scenario: { ...run.scenario, tariff_inr_per_kwh: run.scenario.tariff_inr_per_kwh.map(() => 8) } } as OptimizationRunResponse
    expect(explainSchedule(flatTariff).find((s) => s.startsWith('The battery charged'))).not.toContain('cheaper hours')
  })

  it('warns when the baseline is not a valid reference', () => {
    const broken = { ...run, baseline_feasible: false, baseline_violations: ['grid import above the grid limit'] } as OptimizationRunResponse
    expect(explainSchedule(broken).at(-1)).toBe('The baseline breaks 1 constraint, so every comparison above is against an infeasible reference, not a saving.')
  })

  it('opens the hour view on the first outage hour, or midday', () => {
    expect(defaultHour(run.scenario)).toBe(18)
    expect(defaultHour(undefined)).toBe(12)
  })
})
