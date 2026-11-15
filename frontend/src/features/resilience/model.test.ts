import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OptimizationRunResponse } from '../../api/types'
import { outagePhase, scheduleResponse, sequenceHours } from './model'

const live = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse

describe('outage sequence helpers', () => {
  const run = live('extended_grid_failure')
  const down = run.scenario.grid.availability.flatMap((a, h) => (a ? [] : [h]))

  it('plays from the hour before the outage to the hour after it', () => {
    const hours = sequenceHours(run)
    expect(hours[0]).toBe(down[0] - 1)
    expect(hours[hours.length - 1]).toBe(Math.min(23, down[down.length - 1] + 1))
    expect(sequenceHours(live('normal_day'))).toEqual([])
  })

  it('names the phase of the grid from the scenario', () => {
    expect(outagePhase(run, down[0] - 1).phase).toBe('normal')
    expect(outagePhase(run, down[0])).toEqual({ phase: 'failure', headline: `Grid fails at ${String(down[0]).padStart(2, '0')}:00` })
    expect(outagePhase(run, down[1]).headline).toBe(`Grid still down: hour 2 of ${down.length}`)
    const after = down[down.length - 1] + 1
    if (after <= 23) expect(outagePhase(run, after).phase).toBe('restored')
  })

  it('describes each schedule from its own hourly values', () => {
    const h = down[0]
    for (const view of ['baseline', 'optimized'] as const) {
      const s = view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
      const text = scheduleResponse(run, view, h)
      if (s.battery_discharge_kw[h] > 0.05) expect(text).toMatch(/^Battery discharges/)
      expect(text).toMatch(s.critical_unserved_kw[h] > 0.05 ? /of critical load not served/ : /Critical load fully served/)
    }
  })
})
