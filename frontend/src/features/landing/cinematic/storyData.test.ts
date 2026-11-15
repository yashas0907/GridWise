import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../../../api/types'
import { SCENES, stageAt, storyNumbers } from './storyData'

const live = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse

describe('cinematic story numbers', () => {
  const day = live('normal_day')
  const outage = live('extended_grid_failure')
  const n = storyNumbers(day, outage)

  it('reads every figure from the two backend runs', () => {
    expect(n.baselinePeakKw).toBe(day.baseline_metrics.peak_grid_demand_kw)
    expect(n.optimizedPeakKw).toBe(day.optimized_metrics.peak_grid_demand_kw)
    expect(n.solarDayKwh).toBe(day.optimized_metrics.solar_utilized_kwh)
    expect(n.batteryKwh).toBe(day.scenario.battery.capacity_kwh)
    expect(n.criticalServed.optimized).toBe(outage.resilience.optimized.critical_load_served_percentage)
    expect(n.outageHours).toEqual(outage.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h])))
    expect(Math.sign(n.peakChangePct)).toBe(Math.sign(day.optimized_metrics.peak_grid_demand_kw - day.baseline_metrics.peak_grid_demand_kw))
  })

  it('maps scroll progress to the campus state of each scene', () => {
    expect(stageAt(0, n.outageHours)).toMatchObject({ scene: 0, run: 'day' })
    expect(stageAt(SCENES[1] + 0.01, n.outageHours)).toMatchObject({ scene: 1, run: 'day', hour: 6 })
    expect(stageAt(SCENES[2] + 0.01, n.outageHours)).toMatchObject({ scene: 2, view: 'baseline', hour: 17 })
    expect(stageAt(SCENES[3] - 0.01, n.outageHours)).toMatchObject({ scene: 2, view: 'optimized' })
    const outageStart = stageAt(SCENES[3] + 0.001, n.outageHours)
    expect(outageStart).toMatchObject({ scene: 3, run: 'outage', hour: n.outageHours[0] - 1 })
    expect(stageAt(SCENES[4] - 0.001, n.outageHours).hour).toBeLessThanOrEqual(n.outageHours[n.outageHours.length - 1] + 1)
    expect(stageAt(1, n.outageHours)).toMatchObject({ scene: 4, run: 'day' })
  })
})
