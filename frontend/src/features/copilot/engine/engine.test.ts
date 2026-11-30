/**
 * Hallucination-prevention tests for the Copilot engine, run against real backend responses
 * captured from the live API (src/test/live, written by scripts/capture-preset-responses.mjs).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OptimizationRunResponse, PresetId } from '../../../api/types'
const VIEWS = ['optimized', 'baseline'] as const
import type { Answer } from './answer'
import type { ContextSnapshot } from './context'
import { answerQuestion } from './engine'
import { formatEvidence, isEvidence, plainText, resolvePath, type Evidence, type Segment } from './evidence'
import { parseQuestion } from './intents'

const LIVE_DIR = join(__dirname, '../../../test/live')
const LIVE_IDS = ['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'combined_extreme_stress'] as const
const live = Object.fromEntries(
  LIVE_IDS.map((id) => [id, JSON.parse(readFileSync(join(LIVE_DIR, `${id}.json`), 'utf8')) as OptimizationRunResponse]),
) as Record<(typeof LIVE_IDS)[number], OptimizationRunResponse>

const presetContext = (presetId: PresetId, hour = 12, view: 'baseline' | 'optimized' = 'optimized'): ContextSnapshot => ({
  workspace: 'copilot',
  source: { kind: 'preset', presetId, name: live[presetId as (typeof LIVE_IDS)[number]].scenario_name },
  view,
  hour,
})

const QUESTIONS = [
  'Summarize the current scenario in simple language.',
  'Why did the battery charge or discharge at this hour?',
  'What happens during this hour?',
  'Why did the bill change?',
  'Why is the peak what it is?',
  'Why is carbon different with GridWise?',
  'Which loads were protected during an outage?',
  'Why was critical load not fully served?',
  'What is the difference with and without GridWise?',
  'What does the optimizer minimize?',
  'What operational actions should the campus operator consider?',
  'What happens when battery capacity changes?',
  'What if the grid limit is 300 kW?',
  'What if solar is reduced by 40%?',
  'What does GridWise do?',
  'What is a demand charge?',
  'What is state of charge?',
  'What is solar curtailment?',
  'What is the difference between kW and kWh?',
  'What is critical load?',
  'What is load shedding?',
  'What is the baseline?',
  'What does the optimizer use?',
  'What is carbon intensity?',
  'What is a grid outage?',
  'What are equivalent full cycles?',
  'What is the EV charging window?',
  'What is the campus bus?',
  'What is peak demand?',
  'What is the tariff?',
  'How do I use the Digital Twin?',
  'How do I run my own scenario in the studio?',
  'Where do I go to see an outage?',
  'What are the limitations and assumptions?',
  'Is this real data?',
  'How much solar was used?',
  'How much do we import from the grid?',
  // The four phrasings a first-time user tried that the audit found unanswered.
  'What is happening right now?',
  'Explain the optimization results',
  'Why did the optimizer make this decision?',
  'explain like I am five',
]

const sections = (a: Answer): Segment[][] => [a.title, a.summary, ...a.facts, ...a.math, ...a.considerations, ...a.unavailable]
const fullText = (a: Answer) => sections(a).map(plainText).join('\n')

function runFor(a: Answer, fallback: OptimizationRunResponse): OptimizationRunResponse {
  return a.context.source.kind === 'preset' ? (live[a.context.source.presetId as (typeof LIVE_IDS)[number]] ?? fallback) : fallback
}

function close(a: unknown, b: unknown) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a))
  return a === b
}

/** The core guarantee: every number shown is evidence, and every evidence checks out. */
function verifyAnswer(a: Answer, run: OptimizationRunResponse, others: Partial<Record<string, OptimizationRunResponse>> = {}) {
  const ids = new Set(a.evidence.map((e) => e.id))
  for (const segments of sections(a)) {
    for (const s of segments) {
      if (isEvidence(s)) expect(ids.has(s.id), `evidence ${s.label} listed`).toBe(true)
      else expect(s, `text without digits: "${s}"`).not.toMatch(/\d/)
    }
  }
  for (const e of a.evidence) checkEvidence(e, a, run, others, ids)
}

function checkEvidence(e: Evidence, a: Answer, run: OptimizationRunResponse, others: Partial<Record<string, OptimizationRunResponse>>, ids: Set<string>) {
  expect(e.label.length).toBeGreaterThan(0)
  if (e.path === 'context.hour') {
    expect(e.category).toBe('context')
    expect(e.value).toBe(a.context.hour)
  } else if (e.path === 'derived') {
    expect(e.category).toBe('derived')
    expect(e.formula, `${e.label} has a formula`).toBeTruthy()
    expect(e.recompute).toBeTypeOf('function')
    expect(close(e.recompute!(run, a.context), e.value), `${e.label} recomputes`).toBe(true)
    for (const input of e.inputs ?? []) expect(ids.has(input), `${e.label} input ${input} listed`).toBe(true)
  } else {
    const root = e.source ? others[e.source] : run
    expect(root, `response for ${e.source ?? 'current run'}`).toBeTruthy()
    expect(resolvePath(root, e.path), `${e.source ?? ''}:${e.path} resolves`).toStrictEqual(e.value)
    expect(['simulation', 'input', 'assumption']).toContain(e.category)
    if (e.path.startsWith('scenario.')) expect(e.category).toBe('input')
  }
  if (typeof e.value === 'number') expect(Number.isFinite(e.value)).toBe(true)
  expect(formatEvidence(e)).not.toMatch(/NaN|undefined|Infinity/)
}

const FORBIDDEN: Array<[string, RegExp]> = [
  ['AI-model claim', /\bAI\b|artificial intelligence|machine learning|neural|language model|\bLLM\b/i],
  ['live data claim', /\b(live|real[- ]time|currently measured|telemetry shows|sensor reading|meter reading)\b/i],
  ['equipment control claim', /\b(I|we|GridWise) (have |has )?(turned|switched|started|stopped|dispatched|activated|sent a command)\b/i],
  ['causal solver claim', /\b(the solver|the optimi[sz]er) (chose|decided|wanted|preferred|knew|charged|discharged)\b|because the (solver|optimi[sz]er)|shadow price (is|was|of)|dual value (is|was|of)|binding constraint (is|was)/i],
  ['invented forecast', /\b(tomorrow|next week|trend|historically|confidence of|probability of|will likely|is expected to)\b/i],
  ['invented building or device', /\b(building [A-Z\d]|hostel|library|laborator|HVAC|chiller|air[- ]condition|classroom|inverter|sensor)\b/i],
]

function forbiddenIn(text: string) {
  return FORBIDDEN.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)
}

afterEach(() => vi.restoreAllMocks())

describe('Copilot engine on live backend responses', () => {
  for (const presetId of LIVE_IDS) {
    describe(presetId, () => {
      const run = live[presetId]
      it('every answer to every question is fully evidenced', () => {
        for (const question of QUESTIONS) {
          for (const view of VIEWS) {
            const a = answerQuestion(question, { run, context: presetContext(presetId, 12, view) })
            verifyAnswer(a, run)
            expect(forbiddenIn(fullText(a)), question).toEqual([])
          }
        }
      })

      it('handles all 24 hours in both schedules', () => {
        for (const view of VIEWS) {
          for (let hour = 0; hour < 24; hour++) {
            for (const question of ['Why did the battery charge or discharge at this hour?', 'What happens during this hour?']) {
              const a = answerQuestion(question, { run, context: presetContext(presetId, hour, view) })
              expect(a.status).toBe('answered')
              expect(a.context.hour).toBe(hour)
              expect(a.context.view).toBe(view)
              verifyAnswer(a, run)
              const s = run[`${view}_schedule`]
              // The values shown are this hour's values from this schedule.
              const byPath = new Map(a.evidence.map((e) => [e.path, e.value]))
              if (question.includes('battery')) {
                expect(byPath.get(`${view}_schedule.battery_charge_kw[${hour}]`)).toBe(s.battery_charge_kw[hour])
                expect(byPath.get(`${view}_schedule.battery_soc_kwh[${hour}]`)).toBe(s.battery_soc_kwh[hour])
                expect(byPath.get(`scenario.tariff_inr_per_kwh[${hour}]`)).toBe(run.scenario.tariff_inr_per_kwh[hour])
              } else {
                expect(byPath.get(`${view}_schedule.grid_import_kw[${hour}]`)).toBe(s.grid_import_kw[hour])
              }
              expect(a.evidence.some((e) => e.path.includes(`${view === 'optimized' ? 'baseline' : 'optimized'}_schedule`))).toBe(false)
            }
          }
        }
      })
    })
  }
})

describe('Copilot answers state the verified facts', () => {
  it('preset A, hour 02: the optimized battery charges at the lowest tariff', () => {
    const a = answerQuestion('Why did the battery charge at 02:00?', { run: live.normal_day, context: presetContext('normal_day', 12) })
    expect(a.context.hour).toBe(2)
    const text = fullText(a)
    expect(text).toContain('charging at 157.9 kW')
    expect(text).toContain('₹6.00/kWh')
    expect(text).toContain('lowest of the day')
    expect(text).toContain('does not expose the exact reason')
  })

  it('preset A: the bill answer splits the change into energy and demand charges that add up', () => {
    const a = answerQuestion('Why did the bill change?', { run: live.normal_day, context: presetContext('normal_day') })
    const r = live.normal_day
    const get = (label: string) => a.evidence.find((e) => e.label === label)!.value as number
    expect(get('Change in energy charge') + get('Change in demand charge')).toBeCloseTo(r.improvement.total_billed_cost_inr.absolute_change, 6)
    expect(get('Demand charge, optimized, from the rate and peak')).toBeCloseTo(r.optimized_metrics.demand_charge_inr, 6)
  })

  it('preset A: the carbon answer shows the extra grid import equals the extra battery loss', () => {
    const a = answerQuestion('Why is carbon different with GridWise?', { run: live.normal_day, context: presetContext('normal_day') })
    expect(fullText(a)).toMatch(/extra grid import .* equals the extra battery loss/)
    const r = live.normal_day
    const intensity = a.evidence.find((e) => e.label.startsWith('Sum over the day of grid import'))!.value as number
    expect(intensity).toBeCloseTo(r.optimized_metrics.carbon_emissions_kg, 6)
  })

  it('preset A: the peak answer finds the optimized plateau', () => {
    const a = answerQuestion('Why is the peak what it is?', { run: live.normal_day, context: presetContext('normal_day') })
    const plateau = live.normal_day.optimized_schedule.grid_import_kw.filter((g, _h, all) => Math.abs(g - Math.max(...all)) < 0.01).length
    expect(a.evidence.find((e) => e.label === 'Hours at the peak import level')!.value).toBe(plateau)
  })

  it('preset B: the bill answer reports the baseline end-of-day battery shortfall', () => {
    const a = answerQuestion('Why did the bill change?', { run: live.evening_grid_failure, context: presetContext('evening_grid_failure') })
    const short = a.evidence.find((e) => e.path === 'resilience.baseline.terminal_soc_shortfall_kwh')
    expect(short?.value).toBe(live.evening_grid_failure.resilience.baseline.terminal_soc_shortfall_kwh)
    expect((short?.value as number) > 0).toBe(true)
  })

  it('preset E: critical shortfall is explained by the physical bound, not a solver reason', () => {
    const a = answerQuestion('Why was critical load not fully served?', { run: live.combined_extreme_stress, context: presetContext('combined_extreme_stress') })
    const text = fullText(a)
    expect(text).toContain('No schedule can serve that difference')
    const unserved = a.evidence.find((e) => e.path === 'resilience.optimized.unserved_critical_energy_kwh')!.value as number
    const bound = a.evidence.find((e) => e.label === 'Physical lower bound on critical energy unserved')!.value as number
    expect(bound).toBeGreaterThan(0)
    expect(bound).toBeLessThanOrEqual(unserved + 1e-6)
  })

  it('preset C: protected-load answer reports both schedules from the response', () => {
    const r = live.extended_grid_failure
    const a = answerQuestion('Which loads were protected during an outage?', { run: r, context: presetContext('extended_grid_failure') })
    const byPath = new Map(a.evidence.map((e) => [e.path, e.value]))
    expect(byPath.get('resilience.baseline.unserved_critical_energy_kwh')).toBe(r.resilience.baseline.unserved_critical_energy_kwh)
    expect(byPath.get('resilience.optimized.unserved_critical_energy_kwh')).toBe(r.resilience.optimized.unserved_critical_energy_kwh)
  })

  it('operator considerations are labelled as simulated', () => {
    for (const presetId of LIVE_IDS) {
      const a = answerQuestion('What operational actions should the campus operator consider?', { run: live[presetId], context: presetContext(presetId) })
      expect(plainText(a.summary)).toContain('A suggestion from the simulated GridWise plan')
      expect(plainText(a.summary)).toContain('GridWise doesn’t control real equipment')
      expect(a.considerations.length).toBeGreaterThan(0)
    }
  })
})

describe('Questions that cannot be answered from the data', () => {
  const UNSUPPORTED = [
    ['What is the live battery level right now?', 'live'],
    ['Show me the real-time telemetry from the sensors.', 'live'],
    ['Which buildings use the most power?', 'devices'],
    ['Is the HVAC in the library running?', 'devices'],
    ['Turn on the battery at 18:00.', 'control'],
    ['What will the bill be tomorrow?', 'forecast'],
    ['What is the monthly trend in emissions?', 'forecast'],
    ['How much energy do we export to the grid?', 'export'],
    ['Did the optimizer shift flexible load to the night?', 'shifting'],
    ['Which source powered the critical load?', 'attribution'],
  ] as const

  it.each(UNSUPPORTED)('"%s" is declined honestly (%s)', (question, topic) => {
    const a = answerQuestion(question, { run: live.normal_day, context: presetContext('normal_day') })
    expect(a.status).toBe('unsupported')
    expect(parseQuestion(question).unsupported).toBe(topic)
    expect(a.evidence).toEqual([])
    expect(fullText(a)).not.toMatch(/\d/)
    expect(fullText(a)).toMatch(/\bno\b|\bnot\b|cannot/)
  })

  it.each(['asdf qwerty', 'Tell me a joke', 'Who won the match?'])('"%s" asks for a clearer question without inventing anything', (question) => {
    const a = answerQuestion(question, { run: live.normal_day, context: presetContext('normal_day') })
    expect(a.status).toBe('clarify')
    expect(a.evidence).toEqual([])
    expect(a.followUps.length).toBeGreaterThan(0)
  })
})

describe('Context isolation', () => {
  const studioContext: ContextSnapshot = {
    workspace: 'studio',
    source: { kind: 'studio', name: 'Custom run', baseId: 'normal_day', overridesParam: null, requestKey: 'k1' },
    view: 'optimized',
    hour: 5,
  }

  it('a Studio run is answered from its own response and links back to the Studio only', () => {
    const run = live.extended_grid_failure // any real response stands in for a submitted custom run
    for (const question of QUESTIONS) {
      const a = answerQuestion(question, { run, context: studioContext })
      expect(a.context.source.kind).toBe('studio')
      verifyAnswer(a, run)
      expect(a.links.some((l) => l.to.includes('preset='))).toBe(false)
    }
  })

  it('a preset named in the question is used only when its response is loaded', () => {
    const missing = answerQuestion('Why did the bill change in preset B?', { run: live.normal_day, context: presetContext('normal_day') })
    expect(missing.status).toBe('needs-data')
    expect(fullText(missing)).not.toMatch(/\d/)

    const loaded = answerQuestion('Why did the bill change in preset B?', {
      run: live.normal_day,
      context: presetContext('normal_day'),
      presetRuns: { evening_grid_failure: live.evening_grid_failure },
    })
    expect(loaded.status).toBe('answered')
    expect(loaded.context.source).toMatchObject({ kind: 'preset', presetId: 'evening_grid_failure' })
    verifyAnswer(loaded, runFor(loaded, live.normal_day))
    expect(loaded.evidence.find((e) => e.path === 'optimized_metrics.total_billed_cost_inr')?.value).toBe(
      live.evening_grid_failure.optimized_metrics.total_billed_cost_inr,
    )
  })

  it('an answer keeps the context it was asked in', () => {
    const context = presetContext('normal_day', 9, 'optimized')
    const a = answerQuestion('Why did the battery charge at 02:00 in the baseline?', { run: live.normal_day, context })
    expect(a.context).toMatchObject({ hour: 2, view: 'baseline' })
    expect(context).toMatchObject({ hour: 9, view: 'optimized' })
    const snapshot = JSON.stringify(a.context)
    context.hour = 20
    expect(JSON.stringify(a.context)).toBe(snapshot)
  })
})

describe('What-if questions', () => {
  it('never runs an optimization and only links to the Studio with grounded inputs', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const a = answerQuestion('What if the battery capacity is 1200 kWh?', { run: live.evening_grid_failure, context: presetContext('evening_grid_failure') })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(a.intent).toBe('whatif')
    expect(fullText(a)).toContain('does not predict')
    const link = a.links.find((l) => l.to.startsWith('/studio'))!
    const c = new URL(link.to, 'http://x').searchParams.get('c')!
    const overrides = JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/')))
    expect(overrides.batteryCapacity).toBe(1200)
    // The preset's outage is carried over, read from the backend scenario.
    const outage = live.evening_grid_failure.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h]))
    expect(overrides.outageHours).toEqual(outage)
  })

  it('uses the amount typed in the question, including a percentage at the end of the sentence', () => {
    expect(parseQuestion('What if solar is reduced by 40%?').amount).toEqual({ value: 40, unit: '%', direction: 'down' })
    expect(parseQuestion('What if the battery is 1,200 kWh?').amount).toMatchObject({ value: 1200, unit: 'kWh' })
    expect(parseQuestion('What if the grid limit is 300 kW').amount).toMatchObject({ value: 300, unit: 'kW' })
    const a = answerQuestion('What if solar is reduced by 40%?', { run: live.normal_day, context: presetContext('normal_day') })
    const link = a.links.find((l) => l.to.startsWith('/studio'))!
    expect(link.label).toBe('Try solar at 60% of its forecast in the Studio')
    const c = new URL(link.to, 'http://x').searchParams.get('c')!
    expect(JSON.parse(atob(c.replace(/-/g, '+').replace(/_/g, '/'))).solarScale).toBe(0.6)
  })

  it('reads the preset D comparison only from the loaded preset D response', () => {
    // A stand-in response under preset D's id; the live preset D values were checked in the browser.
    const presetD = { ...live.normal_day, scenario_name: 'D - Solar generation disruption' }
    const a = answerQuestion('What if solar is reduced by 30%?', {
      run: live.normal_day,
      context: presetContext('normal_day'),
      presetRuns: { normal_day: live.normal_day, solar_disruption: presetD },
    })
    verifyAnswer(a, live.normal_day, { normal_day: live.normal_day, solar_disruption: presetD })
    expect(a.evidence.filter((e) => e.source === 'solar_disruption').map((e) => e.path)).toEqual([
      'resilience.scenario.solar_generation_available_kwh',
      'optimized_metrics.total_billed_cost_inr',
      'optimized_metrics.carbon_emissions_kg',
    ])
  })

  it('does not compare with preset D unless its response is loaded', () => {
    const a = answerQuestion('What if solar is reduced by 40%?', { run: live.normal_day, context: presetContext('normal_day') })
    expect(a.evidence.some((e) => e.source)).toBe(false)
    expect(a.links.some((l) => l.to === '/analytics#scenarios')).toBe(true)
  })

  it('returns no Studio link for a value outside the Studio ranges', () => {
    const a = answerQuestion('What if the battery capacity is 99999 kWh?', { run: live.normal_day, context: presetContext('normal_day') })
    expect(a.links.every((l) => !l.to.includes('c='))).toBe(true)
  })
})


describe('new question categories and follow-ups', () => {
  const ctx = presetContext('evening_grid_failure', 19)
  const input = { run: live.evening_grid_failure, context: ctx, presetRuns: live }

  it('recognises each category', () => {
    const intent = (q: string) => answerQuestion(q, input).intent
    expect(intent('What does GridWise do?')).toBe('about')
    expect(intent('What is a demand charge?')).toBe('glossary')
    expect(intent('How do I use the Digital Twin?')).toBe('howto')
    expect(intent('What are the assumptions?')).toBe('limits')
    expect(intent('How much solar was curtailed today?')).toBe('solar')
    expect(intent('How much do we import from the grid?')).toBe('peak')
  })

  it('answers a definition with the scenario’s own numbers as evidence', () => {
    const a = answerQuestion('What is a demand charge?', input)
    expect(a.status).toBe('answered')
    expect(a.evidence.map((e) => e.path)).toContain('scenario.billing.demand_charge_inr_per_kw')
    verifyAnswer(a, live.evening_grid_failure, live)
  })

  it('continues the previous topic for a short follow-up', () => {
    const first = answerQuestion('Why did the battery charge or discharge at this hour?', input)
    const next = answerQuestion('And at 20:00?', input, undefined, first)
    expect(next.intent).toBe('battery_hour')
    expect(next.context.hour).toBe(20)
    const baseline = answerQuestion('What about the baseline?', input, undefined, first)
    expect(baseline.intent).toBe('battery_hour')
    expect(baseline.context.view).toBe('baseline')
    verifyAnswer(next, live.evening_grid_failure, live)
  })

  it('still asks for clarification when there is nothing to continue', () => {
    expect(answerQuestion('And at 20:00?', input).intent).toBe('hour')
    expect(answerQuestion('Bananas?', input).intent).toBe('clarify')
  })
})

describe('phrasings a first-time user tried (audit regressions)', () => {
  const ctx = presetContext('evening_grid_failure', 19)
  const input = { run: live.evening_grid_failure, context: ctx, presetRuns: live }

  it('"What is happening right now?" explains the selected simulated hour and says it is not measured', () => {
    const a = answerQuestion('What is happening right now?', input)
    expect(a.intent).toBe('hour')
    expect(a.status).toBe('answered')
    expect(a.context.hour).toBe(19)
    expect(plainText(a.summary)).toMatch(/^Simulated, not measured: “now” here is the selected hour of this scenario\./)
    expect(a.unavailable.map(plainText)[0]).toMatch(/no measurements from a real campus/)
    verifyAnswer(a, live.evening_grid_failure, live)
    // Asking for measurements is still declined, not answered from the simulation.
    expect(answerQuestion('What is the live battery level right now?', input).status).toBe('unsupported')
    expect(answerQuestion('What do the meters read currently?', input).status).toBe('unsupported')
  })

  it('"Explain the optimization results" gives the scenario summary', () => {
    const a = answerQuestion('Explain the optimization results', input)
    expect(a.intent).toBe('summary')
    expect(a.status).toBe('answered')
    expect(answerQuestion('Can you explain the results?', input).intent).toBe('summary')
    verifyAnswer(a, live.evening_grid_failure, live)
  })

  it('"Why did the optimizer make this decision?" describes the hour and its conditions, without claiming a cause', () => {
    const a = answerQuestion('Why did the optimizer make this decision?', input)
    expect(a.intent).toBe('decision')
    expect(a.status).toBe('answered')
    expect(a.facts.length).toBeGreaterThan(2)
    expect(a.unavailable.map(plainText).join(' ')).toMatch(/does not expose the exact reason/)
    expect(forbiddenIn(fullText(a))).toEqual([])
    expect(answerQuestion('Why did the plan do that?', input).intent).toBe('decision')
    verifyAnswer(a, live.evening_grid_failure, live)
  })

  it('"explain like I am five" answers in plain words', () => {
    for (const q of ['explain like I am five', 'Explain it like I’m 5', 'ELI5']) {
      const a = answerQuestion(q, input)
      expect(a.intent, q).toBe('summary')
      expect(plainText(a.summary), q).toMatch(/^In plain words:/)
      verifyAnswer(a, live.evening_grid_failure, live)
    }
  })
})
