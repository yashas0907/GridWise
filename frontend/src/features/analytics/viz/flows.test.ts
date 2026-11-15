import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../../../api/types'
import { niceCeil } from '../../dispatch/dispatchModel'
import { dailyFlows, durationCurve, hoursAbove } from './flows'

const live = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse

describe('daily energy flows', () => {
  for (const id of ['normal_day', 'extended_grid_failure']) {
    it(`balances supply and use through the bus (${id})`, () => {
      const run = live(id)
      for (const view of ['baseline', 'optimized'] as const) {
        const f = dailyFlows(run, view)
        expect(f.critical + f.flexible + f.ev + f.charge).toBeCloseTo(f.bus, 1)
        const metrics = view === 'optimized' ? run.optimized_metrics : run.baseline_metrics
        expect(f.grid).toBeCloseTo(metrics.total_grid_import_kwh, 1)
        expect(f.solarCurtailed).toBeCloseTo(metrics.solar_curtailed_kwh, 1)
      }
    })
  }

  it('ranks hours for the duration curve without changing the values', () => {
    expect(durationCurve([1, 5, 3])).toEqual([5, 3, 1])
    expect(hoursAbove([100, 95, 50, 89], 0.9)).toBe(2)
  })

  it('rounds axis maxima up to a readable value', () => {
    expect(niceCeil(468)).toBe(500)
    expect(niceCeil(800)).toBe(800)
    expect(niceCeil(120)).toBe(150)
  })
})
