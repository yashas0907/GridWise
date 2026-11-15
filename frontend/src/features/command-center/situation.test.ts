import { describe, expect, it } from 'vitest'
import { makeResilienceRun } from '../../test/resilienceFixture'
import { situation } from './situation'

describe('situation: the Command Center opening sentences', () => {
  it('says plainly when the optimized bill is higher, and why: the baseline ends with less stored energy', () => {
    const run = makeResilienceRun('outage')
    expect(run.improvement.total_billed_cost_inr.verdict).toBe('worsened')
    const s = situation(run)
    expect(s.plan).toMatch(/raises the bill by/)
    expect(s.billReason).toBe(
      'Why the bill is higher: the optimized plan refills the battery to its required end-of-day charge, while the baseline ends 250.0 kWh short, using stored energy it never pays to replace.',
    )
  })

  it('names the combined-cost trade-off when the baseline keeps its battery charge', () => {
    const run = makeResilienceRun('outage')
    run.resilience.baseline.terminal_soc_shortfall_kwh = 0
    expect(situation(run).billReason).toMatch(/minimizes the bill together with the carbon penalty and battery wear/)
  })

  it('adds no bill reason when the bill falls', () => {
    const s = situation(makeResilienceRun('normal'))
    expect(s.plan).toMatch(/cuts the bill by/)
    expect(s.billReason).toBeNull()
  })
})
