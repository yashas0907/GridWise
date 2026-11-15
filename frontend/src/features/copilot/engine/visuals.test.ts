import { describe, expect, it } from 'vitest'
import type { Evidence } from './evidence'
import { evidenceAssets, evidenceHours, evidencePairs } from './visuals'

const ev = (id: string, path: string, value: number, unit: Evidence['unit'], label = id): Evidence => ({ id, label, path, value, unit, category: 'simulation' })

describe('evidence visual helpers', () => {
  const evidence = [
    ev('a', 'optimized_schedule.battery_charge_kw[2]', 40, 'kW'),
    ev('b', 'scenario.tariff_inr_per_kwh[18]', 9.5, 'INR/kWh'),
    ev('c', 'baseline_metrics.peak_grid_demand_kw', 468, 'kW', 'Baseline peak grid demand'),
    ev('d', 'optimized_metrics.peak_grid_demand_kw', 353, 'kW', 'Optimized peak grid demand'),
    ev('e', 'resilience.optimized.unserved_flexible_energy_kwh', 350, 'kWh'),
    { ...ev('f', 'context.hour', 17, 'hour'), category: 'context' as const },
  ]

  it('collects the hours cited by hourly fields and hour values', () => {
    expect(evidenceHours(evidence)).toEqual([2, 17, 18])
  })

  it('names the assets whose fields are read', () => {
    expect(evidenceAssets(evidence)).toEqual(['grid', 'battery', 'flexible'])
  })

  it('pairs baseline and optimized values of the same field, and only complete pairs', () => {
    const pairs = evidencePairs(evidence)
    expect(pairs).toHaveLength(1)
    expect(pairs[0].label).toBe('Peak grid demand')
    expect([pairs[0].baseline.id, pairs[0].optimized.id]).toEqual(['c', 'd'])
  })

  it('ignores values from another preset when placing hours', () => {
    expect(evidenceHours([{ ...ev('x', 'optimized_schedule.grid_import_kw[5]', 1, 'kW'), source: 'normal_day' }])).toEqual([])
  })
})

describe('hour spans stated as text', () => {
  it('reads every hour inside an HH:00–HH:00 span', () => {
    const e: Evidence = { id: 't', label: 'Hours', path: 'derived', value: '16:00–18:00, 22:00–24:00', unit: 'text', category: 'derived' }
    expect(evidenceHours([e])).toEqual([16, 17, 22, 23])
  })
})
