/**
 * Answer builders. Each one reads the backend response through evidence, states facts as the
 * schedule shows them, gives formulas with their inputs, and says plainly what the data cannot
 * tell. The solver reports no dual values or binding-constraint list, so no answer claims to
 * know why the solver chose something: answers describe conditions and identities that can be
 * checked ("the tariff during this hour was...", "this is consistent with...").
 */
import type { OptimizationRunResponse, PresetId } from '../../../api/types'
import { formatHourSpans } from '../../../domain/format'
import { criticalPowerLowerBound } from '../../../domain/resilience'
import { RESILIENCE_STATUS } from '../../../design/status'
import type { Overrides } from '../../studio/studioModel'
import { CONSIDERATION_NOTE, type AnswerLink } from './answer'
import type { ContextSnapshot } from './context'
import { seg, type Evidence, type EvidenceBuilder, type Segment } from './evidence'
import type { ParsedQuestion, UnsupportedTopic } from './intents'
import { whatIfStudioLink, workspaceLinks } from './links'

export interface Draft {
  status: 'answered' | 'unsupported' | 'clarify' | 'needs-data'
  title: Segment[]
  summary: Segment[]
  facts: Segment[][]
  math: Segment[][]
  considerations: Segment[][]
  unavailable: Segment[][]
  links: AnswerLink[]
  followUps: string[]
}

export interface BuildInput {
  run: OptimizationRunResponse
  context: ContextSnapshot
  E: EvidenceBuilder
  parsed: ParsedQuestion
  others: Partial<Record<PresetId, OptimizationRunResponse>>
}

const FLOW = 0.05
const NO_REASON = 'The solver does not expose the exact reason for a decision: it reports no dual values, shadow prices or binding-constraint list.'

const empty = (): Draft => ({ status: 'answered', title: [], summary: [], facts: [], math: [], considerations: [], unavailable: [], links: [], followUps: [] })
const sched = (v: string) => `${v}_schedule`
const metrics = (v: string) => `${v}_metrics`
const other = (v: string) => (v === 'optimized' ? 'baseline' : 'optimized')
/** How the interface names each schedule: the GridWise plan, or the run without GridWise. */
const planName = (v: string) => (v === 'optimized' ? 'GridWise plan' : 'no-GridWise run')
const hoursWhere = (values: readonly number[], test: (value: number, hour: number) => boolean) =>
  values.flatMap((value, hour) => (test(value, hour) ? [hour] : []))
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

/** A text evidence listing hour spans, recomputed from the response by `select`. */
function spansEvidence(E: EvidenceBuilder, label: string, formula: string, select: (run: OptimizationRunResponse) => number[]): Evidence {
  return E.derived(label, 'text', formula, [], (run) => {
    const hours = select(run)
    return hours.length === 0 ? 'none' : formatHourSpans(hours)
  })
}

/** The resilience status as its plain-language label, with the backend code as input evidence. */
function statusEvidence(E: EvidenceBuilder, view: 'baseline' | 'optimized'): Evidence {
  const code = E.field(`resilience.${view}.resilience_status`, `Resilience status code, ${view}`, 'text')
  return E.derived(`Resilience status, ${view}`, 'text', 'resilience_status shown as its label', [code], (r) => RESILIENCE_STATUS[r.resilience[view].resilience_status].label)
}

function outageHours(run: OptimizationRunResponse): number[] {
  return hoursWhere(run.scenario.grid.availability.map((up) => (up ? 0 : 1)), (v) => v === 1)
}

// ---------------------------------------------------------------------------------------
// Battery at an hour
// ---------------------------------------------------------------------------------------

export function batteryHour({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const h = context.hour
  const v = context.view
  const s = sched(v)
  const hour = E.hour()
  const charge = E.field(`${s}.battery_charge_kw[${h}]`, 'Battery charging this hour', 'kW')
  const discharge = E.field(`${s}.battery_discharge_kw[${h}]`, 'Battery discharging this hour', 'kW')
  const socEnd = E.field(`${s}.battery_soc_kwh[${h}]`, 'Stored energy at the end of the hour', 'kWh')
  const socStart =
    h === 0
      ? E.field(`${metrics(v)}.battery_initial_soc_kwh`, 'Stored energy at the start of the day', 'kWh')
      : E.field(`${s}.battery_soc_kwh[${h - 1}]`, 'Stored energy at the start of the hour', 'kWh')
  const tariff = E.field(`scenario.tariff_inr_per_kwh[${h}]`, 'Tariff this hour', 'INR/kWh')
  const grid = E.field(`${s}.grid_import_kw[${h}]`, 'Grid import this hour', 'kW')
  const peak = E.field(`${metrics(v)}.peak_grid_demand_kw`, 'Peak grid import of the day', 'kW')
  const capacity = E.field('scenario.battery.capacity_kwh', 'Battery capacity', 'kWh')
  const maxFraction = E.field('scenario.battery.max_soc_fraction', 'Maximum charge, share of capacity', 'fraction')
  const minFraction = E.field('scenario.battery.min_soc_fraction', 'Minimum charge, share of capacity', 'fraction')
  const etaC = E.field('scenario.battery.charge_efficiency', 'Charging efficiency', 'fraction')
  const etaD = E.field('scenario.battery.discharge_efficiency', 'Discharging efficiency', 'fraction')
  const maxCharge = E.field('scenario.battery.max_charge_kw', 'Maximum charging power', 'kW')
  const maxDischarge = E.field('scenario.battery.max_discharge_kw', 'Maximum discharging power', 'kW')
  const maxSoc = E.derived('Maximum allowed stored energy', 'kWh', 'capacity × maximum charge share', [capacity, maxFraction], (r) => r.scenario.battery.capacity_kwh * r.scenario.battery.max_soc_fraction)
  const minSoc = E.derived('Minimum allowed stored energy', 'kWh', 'capacity × minimum charge share', [capacity, minFraction], (r) => r.scenario.battery.capacity_kwh * r.scenario.battery.min_soc_fraction)

  const chargeKw = charge.value as number
  const dischargeKw = discharge.value as number
  const mode = dischargeKw > FLOW ? 'discharging' : chargeKw > FLOW ? 'charging' : 'idle'

  d.title = seg`Battery during ${hour}, ${planName(v)}`
  d.summary =
    mode === 'charging'
      ? seg`The schedule shows the battery charging at ${charge} during ${hour}, raising stored energy from ${socStart} to ${socEnd}.`
      : mode === 'discharging'
        ? seg`The schedule shows the battery discharging at ${discharge} during ${hour}, lowering stored energy from ${socStart} to ${socEnd}.`
        : seg`The schedule shows the battery idle during ${hour}, holding ${socEnd}.`

  d.facts.push(seg`The price during this hour was ${tariff}. Grid import was ${grid}; the day’s peak import is ${peak}.`)

  const tariffs = run.scenario.tariff_inr_per_kwh
  const levels = [...new Set(tariffs)].sort((a, b) => a - b)
  const level = E.derived('Tariff level this hour (cheapest = 1)', 'count', 'rank of this hour’s tariff among the day’s distinct tariffs', [tariff], (r) => {
    const all = [...new Set(r.scenario.tariff_inr_per_kwh)].sort((a, b) => a - b)
    return all.indexOf(r.scenario.tariff_inr_per_kwh[h]) + 1
  })
  const levelCount = E.derived('Distinct tariff levels in the day', 'count', 'number of distinct values in tariff_inr_per_kwh', [], (r) => new Set(r.scenario.tariff_inr_per_kwh).size)
  if (tariffs[h] === levels[0]) d.facts.push(seg`This hour’s price is the lowest of the day (level ${level} of ${levelCount}).`)
  else if (tariffs[h] === levels[levels.length - 1]) d.facts.push(seg`This hour’s price is the highest of the day (level ${level} of ${levelCount}).`)
  else d.facts.push(seg`This hour’s price is level ${level} of ${levelCount}, counting from the cheapest.`)

  const socEndKwh = socEnd.value as number
  if (Math.abs(socEndKwh - (maxSoc.value as number)) < FLOW) {
    d.facts.push(seg`Stored energy at the end of the hour equals the battery’s maximum, ${maxSoc}, so no more could be stored.`)
  } else if (Math.abs(socEndKwh - (minSoc.value as number)) < FLOW) {
    d.facts.push(seg`Stored energy at the end of the hour equals the battery’s minimum, ${minSoc}, so no more could be drawn.`)
  }
  if (mode === 'charging' && Math.abs(chargeKw - (maxCharge.value as number)) < FLOW) d.facts.push(seg`Charging was at the battery’s power limit, ${maxCharge}.`)
  if (mode === 'discharging' && Math.abs(dischargeKw - (maxDischarge.value as number)) < FLOW) d.facts.push(seg`Discharging was at the battery’s power limit, ${maxDischarge}.`)

  const gridKw = grid.value as number
  if (gridKw > FLOW && Math.abs(gridKw - (peak.value as number)) < 0.01) {
    d.facts.push(seg`Grid import this hour equals the day’s peak, ${peak}. The peak charge is set by that peak, so this is consistent with the schedule holding import at a fixed level.`)
  }
  const available = run.scenario.grid.availability[h]
  if (!available) {
    d.facts.push(seg`The grid is in an outage during ${hour}: grid import is ${grid}, so solar and the battery are the only supply.`)
  } else {
    const later = outageHours(run).find((x) => x > h)
    if (later !== undefined) {
      const next = E.derived('Next grid outage starts', 'clock', 'first later hour where scenario.grid.availability is false', [], (r) => r.scenario.grid.availability.findIndex((up, x) => !up && x > h))
      d.facts.push(
        mode === 'charging'
          ? seg`The scenario has a grid outage starting at ${next}. Storing energy before it is consistent with the battery covering load during the outage; the optimizer is given the outage hours in advance.`
          : seg`The scenario has a grid outage starting at ${next}.`,
      )
    }
  }

  const fromEquation = E.derived(
    'Stored energy at the end of the hour, from the battery equation',
    'kWh',
    'start + charging efficiency × charging − discharging ÷ discharging efficiency',
    [socStart, etaC, charge, discharge, etaD],
    (r) => {
      const sc = r[`${v}_schedule`]
      const start = h === 0 ? r[`${v}_metrics`].battery_initial_soc_kwh : sc.battery_soc_kwh[h - 1]
      return start + r.scenario.battery.charge_efficiency * sc.battery_charge_kw[h] - sc.battery_discharge_kw[h] / r.scenario.battery.discharge_efficiency
    },
  )
  d.math.push(seg`Stored energy, in one-hour steps: ${socStart} + ${etaC} × ${charge} − ${discharge} ÷ ${etaD} = ${fromEquation}. The backend reports ${socEnd}.`)
  const rate = E.field('scenario.billing.demand_charge_inr_per_kw', 'Demand charge rate', 'INR/kW')
  const carbonPrice = E.field('weights.carbon_price_inr_per_kg', 'Carbon price in the objective', 'INR/kg')
  const wear = E.field('scenario.battery.wear_cost_inr_per_kwh', 'Battery wear cost', 'INR/kWh')
  d.math.push(seg`The objective includes the energy charge (price × grid import), the peak charge (${rate} × the day’s peak import), emissions priced at ${carbonPrice}, and battery wear at ${wear} cycled.`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'energy')

  const next = run[`${v}_schedule`]
  const opposite = mode === 'discharging' ? next.battery_charge_kw.findIndex((x) => x > FLOW) : next.battery_discharge_kw.findIndex((x) => x > FLOW)
  if (opposite >= 0) d.followUps.push(`Why did the battery ${mode === 'discharging' ? 'charge' : 'discharge'} at ${String(opposite).padStart(2, '0')}:00?`)
  d.followUps.push('Why did the bill change?', 'What does the optimizer minimize?')
  return d
}

// ---------------------------------------------------------------------------------------
// One hour overall
// ---------------------------------------------------------------------------------------

export function hourOverview({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const h = context.hour
  const v = context.view
  const s = sched(v)
  const hour = E.hour()
  const grid = E.field(`${s}.grid_import_kw[${h}]`, 'Grid import', 'kW')
  const solarUsed = E.field(`${s}.solar_used_kw[${h}]`, 'Solar used', 'kW')
  const forecast = E.field(`scenario.solar_generation_kw[${h}]`, 'Solar forecast', 'kW')
  const multiplier = E.field(`scenario.solar_multiplier[${h}]`, 'Solar multiplier', 'fraction')
  const available = E.derived('Solar available', 'kW', 'forecast × multiplier', [forecast, multiplier], (r) => r.scenario.solar_generation_kw[h] * r.scenario.solar_multiplier[h])
  const charge = E.field(`${s}.battery_charge_kw[${h}]`, 'Battery charging', 'kW')
  const discharge = E.field(`${s}.battery_discharge_kw[${h}]`, 'Battery discharging', 'kW')
  const critServed = E.field(`${s}.critical_served_kw[${h}]`, 'Critical load served', 'kW')
  const critUnserved = E.field(`${s}.critical_unserved_kw[${h}]`, 'Critical load unserved', 'kW')
  const flexServed = E.field(`${s}.flexible_served_kw[${h}]`, 'Flexible load served', 'kW')
  const flexUnserved = E.field(`${s}.flexible_unserved_kw[${h}]`, 'Flexible load unserved', 'kW')
  const ev = E.field(`${s}.ev_charge_kw[${h}]`, 'EV charging', 'kW')

  d.title = seg`What happens during ${hour}, ${planName(v)}`
  d.summary = run.scenario.grid.availability[h]
    ? seg`During ${hour} the campus imports ${grid} from the grid and uses ${solarUsed} of solar.`
    : seg`During ${hour} the grid is in an outage, so the campus runs on ${solarUsed} of solar and ${discharge} from the battery.`
  d.facts.push(seg`Supply: grid ${grid}, solar ${solarUsed} of ${available} available, battery discharging ${discharge}.`)
  d.facts.push(seg`Use: essential load ${critServed}, flexible load ${flexServed}, EV charging ${ev}, battery charging ${charge}.`)
  if ((critUnserved.value as number) > FLOW || (flexUnserved.value as number) > FLOW) {
    d.facts.push(seg`Not served this hour: critical ${critUnserved}, flexible ${flexUnserved}.`)
  }
  const supply = E.derived('Supply', 'kW', 'grid + solar used + battery discharging', [grid, solarUsed, discharge], (r) => {
    const sc = r[`${v}_schedule`]
    return sc.grid_import_kw[h] + sc.solar_used_kw[h] + sc.battery_discharge_kw[h]
  })
  const use = E.derived('Use', 'kW', 'critical served + flexible served + EV + battery charging', [critServed, flexServed, ev, charge], (r) => {
    const sc = r[`${v}_schedule`]
    return sc.critical_served_kw[h] + sc.flexible_served_kw[h] + sc.ev_charge_kw[h] + sc.battery_charge_kw[h]
  })
  d.math.push(seg`Energy balance: supply ${supply} equals use ${use}.`)
  d.unavailable.push(seg`These are campus totals. The model does not say which source supplied which load, and it has no building-level data.`)
  d.links = workspaceLinks(context, 'energy')
  d.followUps.push('Why did the battery charge or discharge at this hour?', 'Summarize the current scenario in simple language.')
  return d
}

/**
 * "Why did the optimizer make this decision?" The solver reports no reasons, so the honest
 * answer is what the schedule does in the selected hour plus the conditions it faced there.
 */
export function decision(input: BuildInput): Draft {
  const over = hourOverview(input)
  const battery = batteryHour(input)
  const d = empty()
  const hour = input.E.hour()
  d.title = seg`What the ${planName(input.context.view)} does during ${hour}, and the conditions around it`
  d.summary = [...over.summary, ' ', ...battery.summary]
  d.facts = [...over.facts, ...battery.facts]
  d.math = [...over.math, ...battery.math]
  d.unavailable = [
    seg`${NO_REASON} So this answer lists what the schedule does and the conditions it faced: the price, the day’s peak, any outage and the battery’s limits. They are consistent with the schedule but do not prove its cause.`,
    ...over.unavailable,
  ]
  d.links = battery.links
  d.followUps.push('What does the optimizer minimize?', 'Explain the difference between baseline and optimized schedules.', 'Why did the bill change?')
  return d
}

// ---------------------------------------------------------------------------------------
// Bill and peak
// ---------------------------------------------------------------------------------------

function costParts(E: EvidenceBuilder, view: 'baseline' | 'optimized') {
  const m = metrics(view)
  return {
    bill: E.field(`${m}.total_billed_cost_inr`, `Total billed cost, ${view}`, 'INR'),
    energy: E.field(`${m}.energy_cost_inr`, `Energy charge, ${view}`, 'INR'),
    demand: E.field(`${m}.demand_charge_inr`, `Demand charge, ${view}`, 'INR'),
    peak: E.field(`${m}.peak_grid_demand_kw`, `Peak grid import, ${view}`, 'kW'),
  }
}

export function bill({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const b = costParts(E, 'baseline')
  const o = costParts(E, 'optimized')
  const change = E.field('improvement.total_billed_cost_inr.absolute_change', 'Change in total billed cost', 'INR')
  const rate = E.field('scenario.billing.demand_charge_inr_per_kw', 'Demand charge rate', 'INR/kW')
  const up = (change.value as number) > 0
  d.title = seg`Why the bill ${up ? 'increased' : 'decreased'}`
  d.summary = seg`The bill with GridWise is ${o.bill} against ${b.bill} without GridWise, a change of ${change}.`
  d.facts.push(seg`Without GridWise: energy charge ${b.energy} and peak charge ${b.demand}. With GridWise: energy charge ${o.energy} and peak charge ${o.demand}.`)
  d.facts.push(seg`Peak grid import: ${b.peak} without GridWise, ${o.peak} with GridWise.`)
  const energyChange = E.derived('Change in energy charge', 'INR', 'optimized energy charge − baseline energy charge', [o.energy, b.energy], (r) => r.optimized_metrics.energy_cost_inr - r.baseline_metrics.energy_cost_inr)
  const demandChange = E.derived('Change in demand charge', 'INR', 'optimized demand charge − baseline demand charge', [o.demand, b.demand], (r) => r.optimized_metrics.demand_charge_inr - r.baseline_metrics.demand_charge_inr)
  d.math.push(seg`Bill = energy charge + peak charge. The change splits into ${energyChange} of energy charge and ${demandChange} of peak charge.`)
  const demandCheck = E.derived('Demand charge, optimized, from the rate and peak', 'INR', 'rate × peak grid import', [rate, o.peak], (r) => r.scenario.billing.demand_charge_inr_per_kw * r.optimized_metrics.peak_grid_demand_kw)
  d.math.push(seg`Peak charge = ${rate} × peak import: ${rate} × ${o.peak} = ${demandCheck}.`)

  const shortfall = run.resilience.baseline.terminal_soc_shortfall_kwh
  if (shortfall > FLOW) {
    const short = E.field('resilience.baseline.terminal_soc_shortfall_kwh', 'Without GridWise: battery short of its end-of-day need', 'kWh')
    const finalB = E.field('baseline_metrics.battery_final_soc_kwh', 'Without GridWise: battery at end of day', 'kWh')
    const finalO = E.field('optimized_metrics.battery_final_soc_kwh', 'With GridWise: battery at end of day', 'kWh')
    d.facts.push(
      run.baseline_metrics.total_billed_cost_inr < run.optimized_metrics.total_billed_cost_inr
        ? seg`Without GridWise, the campus ends the day with ${finalB}, which is ${short} short of its end-of-day battery requirement; the GridWise plan ends with ${finalO}. Part of the no-GridWise run’s lower bill is energy borrowed from the battery and not replaced.`
        : seg`Without GridWise, the campus ends the day ${short} short of its end-of-day battery requirement; the GridWise plan ends with ${finalO}.`,
    )
  }
  if (up && shortfall <= FLOW) {
    d.math.push(seg`The optimizer minimizes its objective, not the bill alone: the objective also prices carbon and battery wear.`)
    d.followUps.push('What does the optimizer minimize?')
  }
  const billingAssumption = run.assumptions.findIndex((a) => a.name === 'demand_charge_inr_per_kw')
  if (billingAssumption >= 0) {
    d.unavailable.push(seg`About the peak charge, the backend states: ${E.field(`assumptions[${billingAssumption}].description`, 'Backend assumption about the demand charge', 'text', { category: 'assumption' })}`)
  }
  d.links = workspaceLinks(context, 'economics')
  d.followUps.push('Why is the peak what it is?', 'Why is the optimized carbon result different?')
  return d
}

export function peak({ context, E }: BuildInput): Draft {
  const d = empty()
  const v = context.view
  const p = E.field(`${metrics(v)}.peak_grid_demand_kw`, `Peak grid import, ${v}`, 'kW')
  const pOther = E.field(`${metrics(other(v))}.peak_grid_demand_kw`, `Peak grid import, ${other(v)}`, 'kW')
  const demand = E.field(`${metrics(v)}.demand_charge_inr`, `Demand charge, ${v}`, 'INR')
  const rate = E.field('scenario.billing.demand_charge_inr_per_kw', 'Demand charge rate', 'INR/kW')
  const atPeak = (r: OptimizationRunResponse) => {
    const g = r[`${v}_schedule`].grid_import_kw
    const max = Math.max(...g)
    return hoursWhere(g, (x) => max > FLOW && Math.abs(x - max) < 0.01)
  }
  const count = E.derived('Hours at the peak import level', 'hours', 'hours where grid_import_kw is within 0.01 kW of its maximum', [p], (r) => atPeak(r).length)
  const spans = spansEvidence(E, 'When import is at the peak', 'hours where grid_import_kw is within 0.01 kW of its maximum', atPeak)
  d.title = seg`Peak grid import, ${planName(v)}`
  d.summary = seg`The ${planName(v)}’s peak grid import is ${p}, against ${pOther} in the ${planName(other(v))}.`
  d.facts.push(
    (count.value as number) > 1
      ? seg`Grid import is at that level in ${count}: ${spans}. Holding import at one level is consistent with keeping the peak charge low.`
      : seg`Grid import reaches that level only during ${spans}.`,
  )
  const check = E.derived(`Demand charge, ${v}, from the rate and peak`, 'INR', 'rate × peak grid import', [rate, p], (r) => r.scenario.billing.demand_charge_inr_per_kw * r[`${v}_metrics`].peak_grid_demand_kw)
  d.math.push(seg`Peak charge = rate × peak: ${rate} × ${p} = ${check}; the backend reports ${demand}.`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'economics')
  d.followUps.push('Why did the bill change?', 'What operational actions should the campus operator consider?')
  return d
}

// ---------------------------------------------------------------------------------------
// Carbon
// ---------------------------------------------------------------------------------------

export function carbon({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const eb = E.field('baseline_metrics.carbon_emissions_kg', 'Emissions, baseline', 'kg')
  const eo = E.field('optimized_metrics.carbon_emissions_kg', 'Emissions, optimized', 'kg')
  const change = E.field('improvement.carbon_emissions_kg.absolute_change', 'Change in emissions', 'kg')
  const gb = E.field('baseline_metrics.total_grid_import_kwh', 'Grid import, baseline', 'kWh')
  const go = E.field('optimized_metrics.total_grid_import_kwh', 'Grid import, optimized', 'kWh')
  const worse = (change.value as number) > 0
  d.title = seg`Why carbon is ${worse ? 'higher' : 'lower'} with GridWise`
  d.summary = seg`Emissions with GridWise are ${eo} against ${eb} without GridWise, a change of ${change}. All emissions here come from grid imports: ${go} with GridWise against ${gb}.`

  const loss = (r: OptimizationRunResponse, view: 'baseline' | 'optimized') => {
    const m = r[`${view}_metrics`]
    return m.battery_charged_kwh - m.battery_discharged_kwh - (m.battery_final_soc_kwh - m.battery_initial_soc_kwh)
  }
  const inputsB = ['charged', 'discharged', 'final_soc', 'initial_soc'].map((k) => E.field(`baseline_metrics.battery_${k === 'final_soc' ? 'final_soc_kwh' : k === 'initial_soc' ? 'initial_soc_kwh' : `${k}_kwh`}`, `Battery ${k.replace('_', ' ')}, baseline`, 'kWh'))
  const inputsO = ['charged', 'discharged', 'final_soc', 'initial_soc'].map((k) => E.field(`optimized_metrics.battery_${k === 'final_soc' ? 'final_soc_kwh' : k === 'initial_soc' ? 'initial_soc_kwh' : `${k}_kwh`}`, `Battery ${k.replace('_', ' ')}, optimized`, 'kWh'))
  const lossB = E.derived('Battery round-trip loss, baseline', 'kWh', 'charged − discharged − (end-of-day − start-of-day stored energy)', inputsB, (r) => loss(r, 'baseline'), { decimals: 3 })
  const lossO = E.derived('Battery round-trip loss, optimized', 'kWh', 'charged − discharged − (end-of-day − start-of-day stored energy)', inputsO, (r) => loss(r, 'optimized'), { decimals: 3 })
  const importDiff = E.derived('Extra grid import, optimized − baseline', 'kWh', 'optimized grid import − baseline grid import', [go, gb], (r) => r.optimized_metrics.total_grid_import_kwh - r.baseline_metrics.total_grid_import_kwh, { decimals: 3 })
  const lossDiff = E.derived('Extra battery loss, optimized − baseline', 'kWh', 'optimized loss − baseline loss', [lossO, lossB], (r) => loss(r, 'optimized') - loss(r, 'baseline'), { decimals: 3 })
  d.facts.push(seg`The battery loses ${lossB} over the day without GridWise and ${lossO} with GridWise.`)

  // The identity only holds when everything else in the energy balance is the same.
  const sameOtherwise =
    Math.abs(run.optimized_metrics.solar_utilized_kwh - run.baseline_metrics.solar_utilized_kwh) < 1e-6 &&
    Math.abs(run.optimized_metrics.ev_energy_delivered_kwh - run.baseline_metrics.ev_energy_delivered_kwh) < 1e-6 &&
    Math.abs(run.resilience.optimized.total_unserved_energy_kwh - run.resilience.baseline.total_unserved_energy_kwh) < 1e-6
  if (sameOtherwise && Math.abs((importDiff.value as number) - (lossDiff.value as number)) < 0.01) {
    d.math.push(seg`Both schedules use the same solar and serve the same load, so the extra grid import ${importDiff} equals the extra battery loss ${lossDiff}.`)
  } else {
    d.math.push(seg`Grid import differs by ${importDiff} and battery losses by ${lossDiff}; solar use or served load also differ, so the two are not equal.`)
  }
  const intensitySum = E.derived('Sum over the day of grid import × carbon intensity, optimized', 'kg', 'Σ grid_import_kw[h] × grid_carbon_kg_per_kwh[h] × one hour', [go], (r) => sum(r.optimized_schedule.grid_import_kw.map((g, h) => g * r.scenario.grid_carbon_kg_per_kwh[h])))
  d.math.push(seg`Emissions = grid import × hourly carbon intensity, summed over the day: ${intensitySum}, as the backend reports (${eo}).`)

  const parts = (['energy_cost_inr', 'demand_charge_inr', 'carbon_penalty_inr', 'battery_wear_cost_inr'] as const).map((key) =>
    E.derived(`Change in ${key.replace(/_inr$/, '').replace(/_/g, ' ')}`, 'INR', `optimized ${key} − baseline ${key}`, [], (r) => r.optimized_metrics[key] - r.baseline_metrics[key], { decimals: 1 }),
  )
  const objectiveChange = E.derived('Change in objective value', 'INR', 'optimized objective_value_inr − baseline objective_value_inr', [], (r) => r.optimized_metrics.objective_value_inr - r.baseline_metrics.objective_value_inr, { decimals: 1 })
  const price = E.field('weights.carbon_price_inr_per_kg', 'Carbon price in the objective', 'INR/kg')
  d.math.push(seg`The objective prices emissions at ${price}. Its change is energy charge ${parts[0]} + peak charge ${parts[1]} + carbon penalty ${parts[2]} + battery wear ${parts[3]} = ${objectiveChange}.`)
  if (worse && (parts[1].value as number) < 0) {
    d.facts.push(seg`This is consistent with the schedule accepting ${parts[2]} of carbon penalty while the peak charge changes by ${parts[1]}.`)
  }
  const assumption = run.assumptions.findIndex((a) => a.name === 'scenario_data')
  if (assumption >= 0) d.unavailable.push(seg`Carbon intensities are synthetic scenario inputs. ${E.field(`assumptions[${assumption}].description`, 'Backend assumption about the scenario data', 'text', { category: 'assumption' })}`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'carbon')
  d.followUps.push('What does the optimizer minimize?', 'Why did the bill change?')
  return d
}

// ---------------------------------------------------------------------------------------
// Resilience
// ---------------------------------------------------------------------------------------

function stageSentence(run: OptimizationRunResponse, E: EvidenceBuilder): Segment[] | null {
  const stages = run.solver.priority_stages
  if (run.solver.method !== 'lexicographic' || stages.length !== 4) return null
  const v = stages.map((stage, i) => E.field(`solver.priority_stages[${i}].objective_value`, `Stage optimum: ${stage.name.replace(/_/g, ' ')}`, i === 3 ? 'INR' : 'kWh'))
  return seg`The optimizer works in priority order, each stage keeping the result before it: essential energy not supplied (minimum ${v[0]}), then flexible and EV energy not supplied (${v[1]}), then end-of-day battery shortfall (${v[2]}), then cost (${v[3]}).`
}

export function protectedLoads({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const shedding = run.scenario.resilience.allow_load_shedding
  const outage = spansEvidence(E, 'Grid outage hours', 'hours where scenario.grid.availability is false', outageHours)
  const critB = E.field('resilience.baseline.critical_load_served_percentage', 'Critical load served, baseline', '%')
  const critO = E.field('resilience.optimized.critical_load_served_percentage', 'Critical load served, optimized', '%')
  const flexB = E.field('resilience.baseline.flexible_load_served_percentage', 'Flexible load served, baseline', '%')
  const flexO = E.field('resilience.optimized.flexible_load_served_percentage', 'Flexible load served, optimized', '%')
  const ucO = E.field('resilience.optimized.unserved_critical_energy_kwh', 'Critical energy unserved, optimized', 'kWh')
  const ucB = E.field('resilience.baseline.unserved_critical_energy_kwh', 'Critical energy unserved, baseline', 'kWh')
  const ufO = E.field('resilience.optimized.unserved_flexible_energy_kwh', 'Flexible energy unserved, optimized', 'kWh')
  const ufB = E.field('resilience.baseline.unserved_flexible_energy_kwh', 'Flexible energy unserved, baseline', 'kWh')
  const evO = E.field('resilience.optimized.ev_unserved_energy_kwh', 'EV energy unserved, optimized', 'kWh')
  const status = statusEvidence(E, 'optimized')
  d.title = seg`Which loads are protected`
  d.summary = seg`Grid outage: ${outage}. With GridWise, ${critO} of essential load and ${flexO} of flexible load are served (status: ${status}).`
  d.facts.push(seg`Without GridWise: ${critB} of essential and ${flexB} of flexible load served.`)
  d.facts.push(seg`Energy not supplied with GridWise: essential ${ucO}, flexible ${ufO}, EV ${evO}. Without GridWise: essential ${ucB}, flexible ${ufB}.`)
  if (outageHours(run).length > 0) {
    const bat = E.field('resilience.optimized.battery_energy_delivered_during_outages_kwh', 'Battery energy delivered during outages, optimized', 'kWh')
    const sol = E.field('resilience.optimized.solar_energy_used_during_outages_kwh', 'Solar energy used during outages, optimized', 'kWh')
    d.facts.push(seg`During the outage the GridWise plan draws ${bat} from the battery and uses ${sol} of solar.`)
  }
  const ucDelta = run.resilience.baseline.unserved_critical_energy_kwh - run.resilience.optimized.unserved_critical_energy_kwh
  const ufDelta = run.resilience.optimized.unserved_flexible_energy_kwh - run.resilience.baseline.unserved_flexible_energy_kwh
  if (ucDelta > FLOW && ufDelta > FLOW) {
    const less = E.derived('Less critical energy unserved, optimized against baseline', 'kWh', 'baseline − optimized critical unserved', [ucB, ucO], (r) => r.resilience.baseline.unserved_critical_energy_kwh - r.resilience.optimized.unserved_critical_energy_kwh)
    const more = E.derived('More flexible energy unserved, optimized against baseline', 'kWh', 'optimized − baseline flexible unserved', [ufO, ufB], (r) => r.resilience.optimized.unserved_flexible_energy_kwh - r.resilience.baseline.unserved_flexible_energy_kwh)
    d.facts.push(seg`Trade-off: the GridWise plan leaves ${less} less essential energy not supplied and ${more} more flexible energy not supplied than without GridWise.`)
  }
  if (!shedding) d.facts.push(seg`Pausing power is not allowed in this scenario, so every kWh must be served or the scenario is impossible.`)
  const stages = stageSentence(run, E)
  if (stages) d.math.push(stages)
  const fraction = E.field('scenario.resilience.critical_load_fraction', 'Critical share of building demand', 'fraction')
  d.math.push(seg`Essential load is a fixed share of building demand in every hour: ${fraction}.`)
  d.unavailable.push(seg`GridWise has no list of the buildings or devices that make up critical or flexible load; the split is a single share applied to the whole campus.`)
  d.links = workspaceLinks(context, 'resilience')
  d.followUps.push('Why was critical load not fully served?', 'What operational actions should the campus operator consider?')
  return d
}

export function criticalUnserved({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const v = context.view
  const r = run.resilience[v]
  const unserved = E.field(`resilience.${v}.unserved_critical_energy_kwh`, `Critical energy unserved, ${v}`, 'kWh')
  const served = E.field(`resilience.${v}.critical_load_served_percentage`, `Critical load served, ${v}`, '%')
  d.title = seg`Essential load, ${planName(v)}`
  if (r.unserved_critical_energy_kwh <= FLOW) {
    d.summary = seg`All essential load is served in the ${planName(v)}: ${served}, with ${unserved} not supplied.`
    d.links = workspaceLinks(context, 'resilience')
    d.followUps.push('Which loads were protected during an outage?')
    return d
  }
  const hours = spansEvidence(E, 'Hours with critical load unserved', `hours where ${v}_schedule.critical_unserved_kw > 0.05`, (x) => hoursWhere(x[`${v}_schedule`].critical_unserved_kw, (u) => u > FLOW))
  const lol = E.field(`resilience.${v}.critical_loss_of_load_hours`, 'Hours with critical load lost', 'hours')
  d.summary = seg`In the ${planName(v)} ${unserved} of essential demand is not served (${served} served), during ${hours} (${lol}).`
  const bound = criticalPowerLowerBound(run)
  if (bound.kwh > FLOW) {
    const boundEv = E.derived('Physical lower bound on critical energy unserved', 'kWh', 'Σ over outage hours of max(0, critical demand − solar available − maximum battery discharge)', [], (x) => criticalPowerLowerBound(x).kwh)
    const boundHours = spansEvidence(E, 'Hours where critical demand exceeds solar plus battery power', 'outage hours where critical demand > solar available + maximum discharge', (x) => criticalPowerLowerBound(x).hours)
    const maxDischarge = E.field('scenario.battery.max_discharge_kw', 'Maximum discharging power', 'kW')
    d.math.push(seg`In ${boundHours} the grid is down and essential demand exceeds available solar plus the battery’s maximum discharge (${maxDischarge}). No schedule can serve that difference, at least ${boundEv}.`)
  } else {
    d.math.push(seg`No outage hour has essential demand above available solar plus the battery’s maximum discharge, so the battery’s power limit alone does not explain the shortfall.`)
  }
  const unservedHours = hoursWhere(run[`${v}_schedule`].critical_unserved_kw, (u) => u > FLOW)
  const minSocKwh = run.scenario.battery.capacity_kwh * run.scenario.battery.min_soc_fraction
  if (unservedHours.length > 0 && unservedHours.every((x) => Math.abs(run[`${v}_schedule`].battery_soc_kwh[x] - minSocKwh) < FLOW)) {
    const capacity = E.field('scenario.battery.capacity_kwh', 'Battery capacity', 'kWh')
    const minFraction = E.field('scenario.battery.min_soc_fraction', 'Minimum charge, share of capacity', 'fraction')
    const minSoc = E.derived('Minimum allowed stored energy', 'kWh', 'capacity × minimum charge share', [capacity, minFraction], (x) => x.scenario.battery.capacity_kwh * x.scenario.battery.min_soc_fraction)
    d.facts.push(seg`At the end of every hour with essential load not supplied, stored energy is at the battery’s minimum, ${minSoc}: the schedule shows no stored energy left to give.`)
  }
  if (v === 'optimized' && run.solver.method === 'lexicographic' && run.solver.priority_stages[0]?.name === 'critical_load') {
    const stage = E.field('solver.priority_stages[0].objective_value', 'Stage optimum: critical load', 'kWh')
    d.math.push(seg`The optimizer minimizes essential energy not supplied first, before any cost; the minimum it reports for that stage is ${stage}.`)
  }
  if (v === 'baseline') d.facts.push(seg`Without GridWise, the campus follows fixed rules without foresight, so its shortfall is not a minimum.`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'resilience')
  d.followUps.push('Which loads were protected during an outage?', 'What happens when battery capacity changes?')
  return d
}

// ---------------------------------------------------------------------------------------
// Summary, comparison, objective
// ---------------------------------------------------------------------------------------

export function summary({ context, E, parsed }: BuildInput): Draft {
  const d = empty()
  const name = E.field('scenario_name', 'Scenario', 'text')
  const outage = spansEvidence(E, 'Grid outage hours', 'hours where scenario.grid.availability is false', outageHours)
  const reduced = spansEvidence(E, 'Hours with reduced solar', 'hours where scenario.solar_multiplier < 1', (x) => hoursWhere(x.scenario.solar_multiplier, (m) => m < 1))
  const cap = E.field('scenario.battery.capacity_kwh', 'Battery capacity', 'kWh', { decimals: 0 })
  const power = E.field('scenario.battery.max_discharge_kw', 'Maximum discharging power', 'kW', { decimals: 0 })
  const status = statusEvidence(E, 'optimized')
  const billO = E.field('optimized_metrics.total_billed_cost_inr', 'Total billed cost, optimized', 'INR')
  const billB = E.field('baseline_metrics.total_billed_cost_inr', 'Total billed cost, baseline', 'INR')
  const peakO = E.field('optimized_metrics.peak_grid_demand_kw', 'Peak grid import, optimized', 'kW')
  const peakB = E.field('baseline_metrics.peak_grid_demand_kw', 'Peak grid import, baseline', 'kW')
  const co2O = E.field('optimized_metrics.carbon_emissions_kg', 'Emissions, optimized', 'kg', { decimals: 0 })
  const co2B = E.field('baseline_metrics.carbon_emissions_kg', 'Emissions, baseline', 'kg', { decimals: 0 })
  const crit = E.field('resilience.optimized.critical_load_served_percentage', 'Critical load served, optimized', '%')
  d.title = seg`Summary: ${name}`
  d.summary = parsed.simple
    ? seg`In plain words: ${name} is one pretend day on a campus that buys electricity from the grid, makes some from solar panels and keeps some in a big battery. GridWise plans the whole day so the bill and the busiest moment on the grid stay low, and the most important equipment keeps power if the grid fails. It then compares that plan with a simple set of fixed rules. Grid outage: ${outage}.`
    : seg`${name} is one simulated campus day. Grid outage: ${outage}. Reduced solar: ${reduced}. Battery: ${cap}, up to ${power}.`
  d.facts.push(seg`With GridWise: bill ${billO} (without GridWise ${billB}), peak import ${peakO} (without GridWise ${peakB}), emissions ${co2O} (without GridWise ${co2B}).`)
  d.facts.push(seg`Essential load served with GridWise: ${crit}. Resilience status: ${status}.`)
  d.unavailable.push(seg`This is a simulation on synthetic data, not a measurement of a real campus.`)
  d.links = workspaceLinks(context)
  d.followUps.push('Explain the difference between baseline and optimized schedules.', 'Why did the bill change?', 'Which loads were protected during an outage?')
  return d
}

export function comparison({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const rows: Array<[string, string, 'INR' | 'kW' | 'kg' | 'kWh' | 'count']> = [
    ['total_billed_cost_inr', 'Total billed cost', 'INR'],
    ['peak_grid_demand_kw', 'Peak grid import', 'kW'],
    ['carbon_emissions_kg', 'Emissions', 'kg'],
    ['total_grid_import_kwh', 'Grid import', 'kWh'],
    ['battery_charged_kwh', 'Battery charged', 'kWh'],
    ['battery_discharged_kwh', 'Battery discharged', 'kWh'],
  ]
  d.title = seg`Without GridWise vs with GridWise`
  d.summary = seg`Without GridWise, the campus follows fixed rules hour by hour; the GridWise plan is planned for the whole day by the optimizer.`
  for (const [key, label, unit] of rows) {
    const b = E.field(`baseline_metrics.${key}`, `${label}, baseline`, unit)
    const o = E.field(`optimized_metrics.${key}`, `${label}, optimized`, unit)
    d.facts.push(seg`${label}: ${b} without GridWise, ${o} with GridWise.`)
  }
  const chargeHours = (view: 'baseline' | 'optimized') => (x: OptimizationRunResponse) => hoursWhere(x[`${view}_schedule`].battery_charge_kw, (c) => c > FLOW)
  const dischargeHours = (view: 'baseline' | 'optimized') => (x: OptimizationRunResponse) => hoursWhere(x[`${view}_schedule`].battery_discharge_kw, (c) => c > FLOW)
  d.facts.push(seg`Battery charging hours: without GridWise ${spansEvidence(E, 'Charging hours, baseline', 'hours where baseline battery_charge_kw > 0.05', chargeHours('baseline'))}; optimized ${spansEvidence(E, 'Charging hours, optimized', 'hours where optimized battery_charge_kw > 0.05', chargeHours('optimized'))}.`)
  d.facts.push(seg`Battery discharging hours: without GridWise ${spansEvidence(E, 'Discharging hours, baseline', 'hours where baseline battery_discharge_kw > 0.05', dischargeHours('baseline'))}; optimized ${spansEvidence(E, 'Discharging hours, optimized', 'hours where optimized battery_discharge_kw > 0.05', dischargeHours('optimized'))}.`)
  if (!run.baseline_feasible) d.facts.push(seg`Without GridWise, the campus breaks at least one limit, so these differences are against an invalid comparison, not savings.`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'scenarios')
  d.followUps.push('Why did the bill change?', 'Why is the optimized carbon result different?', 'What does the optimizer minimize?')
  return d
}

export function objective({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const we = E.field('weights.energy_cost_weight', 'Energy cost weight', 'weight')
  const wd = E.field('weights.demand_charge_weight', 'Demand charge weight', 'weight')
  const cp = E.field('weights.carbon_price_inr_per_kg', 'Carbon price', 'INR/kg')
  const wear = E.field('scenario.battery.wear_cost_inr_per_kwh', 'Battery wear cost', 'INR/kWh')
  const method = E.field('solver.method', 'Solver method', 'text')
  d.title = seg`What the optimizer minimizes`
  d.summary = seg`The objective is energy charge × ${we} + peak charge × ${wd} + emissions × ${cp} + battery wear at ${wear} cycled.`
  d.facts.push(seg`Weights steer the optimizer only; the bill always uses the real price and peak charge, and the carbon price is never billed. Method: ${method}.`)
  const stages = stageSentence(run, E)
  if (stages) d.math.push(stages)
  const ob = E.field('baseline_metrics.objective_value_inr', 'Objective value, baseline', 'INR')
  const oo = E.field('optimized_metrics.objective_value_inr', 'Objective value, optimized', 'INR')
  d.math.push(seg`Objective value: ${ob} without GridWise, ${oo} for the GridWise plan.`)
  d.unavailable.push(seg`${NO_REASON}`)
  d.links = workspaceLinks(context, 'economics')
  d.followUps.push('Why is the optimized carbon result different?', 'Why did the bill change?')
  return d
}

// ---------------------------------------------------------------------------------------
// Operator considerations
// ---------------------------------------------------------------------------------------

export function actions({ run, context, E }: BuildInput): Draft {
  const d = empty()
  const o = run.optimized_schedule
  d.title = seg`Operator considerations`
  d.summary = seg`${CONSIDERATION_NOTE}`
  const outages = outageHours(run)
  if (outages.length > 0 && outages[0] > 0) {
    const start = outages[0]
    const startEv = E.derived('Grid outage starts', 'clock', 'first hour where scenario.grid.availability is false', [], (x) => x.scenario.grid.availability.findIndex((up) => !up))
    const soc = E.field(`optimized_schedule.battery_soc_kwh[${start - 1}]`, 'With GridWise: battery before the blackout', 'kWh')
    d.considerations.push(seg`Have the battery charged before the outage at ${startEv}: with GridWise it holds ${soc} at the end of the hour before.`)
  }
  const g = o.grid_import_kw
  const max = Math.max(...g)
  const plateau = hoursWhere(g, (x) => max > FLOW && Math.abs(x - max) < 0.01)
  if (plateau.length > 1) {
    const pk = E.field('optimized_metrics.peak_grid_demand_kw', 'Peak grid import, optimized', 'kW')
    const count = E.derived('Hours at the peak import level', 'hours', 'hours where optimized grid_import_kw is within 0.01 kW of its maximum', [pk], (x) => {
      const gg = x.optimized_schedule.grid_import_kw
      const m = Math.max(...gg)
      return hoursWhere(gg, (y) => Math.abs(y - m) < 0.01).length
    })
    d.considerations.push(seg`A grid-import limit near ${pk} matches the GridWise plan, which holds import at that level in ${count}.`)
  }
  const avg = (power: number[]) => {
    const total = sum(power)
    return total > FLOW ? sum(power.map((p, h) => p * run.scenario.tariff_inr_per_kwh[h])) / total : null
  }
  const evO = avg(o.ev_charge_kw)
  const evB = avg(run.baseline_schedule.ev_charge_kw)
  if (evO !== null && evB !== null && evO < evB - 0.005) {
    const tariffAvg = (view: 'baseline' | 'optimized') => (x: OptimizationRunResponse) => {
      const p = x[`${view}_schedule`].ev_charge_kw
      return sum(p.map((kw, h) => kw * x.scenario.tariff_inr_per_kwh[h])) / sum(p)
    }
    const a = E.derived('Average tariff of EV charging, optimized', 'INR/kWh', 'Σ ev_charge_kw × tariff ÷ Σ ev_charge_kw', [], tariffAvg('optimized'))
    const b = E.derived('Average tariff of EV charging, baseline', 'INR/kWh', 'Σ ev_charge_kw × tariff ÷ Σ ev_charge_kw', [], tariffAvg('baseline'))
    const hours = spansEvidence(E, 'EV charging hours, optimized', 'hours where optimized ev_charge_kw > 0.05', (x) => hoursWhere(x.optimized_schedule.ev_charge_kw, (p) => p > FLOW))
    d.considerations.push(seg`Charge the EV fleet in ${hours}, as the GridWise plan does: an average price of ${a}, against ${b} for plug-in-and-charge.`)
  }
  if (run.resilience.optimized.unserved_flexible_energy_kwh > FLOW) {
    const flex = E.field('resilience.optimized.unserved_flexible_energy_kwh', 'Flexible energy unserved, optimized', 'kWh')
    const hours = spansEvidence(E, 'Hours with flexible load shed, optimized', 'hours where optimized flexible_unserved_kw > 0.05', (x) => hoursWhere(x.optimized_schedule.flexible_unserved_kw, (u) => u > FLOW))
    d.considerations.push(seg`Plan which flexible loads could be reduced during ${hours}: the simulation sheds ${flex} of flexible load.`)
  }
  if (run.resilience.optimized.unserved_critical_energy_kwh > FLOW) {
    const crit = E.field('resilience.optimized.unserved_critical_energy_kwh', 'Critical energy unserved, optimized', 'kWh')
    d.considerations.push(seg`Essential load is at risk: even the GridWise plan leaves ${crit} not supplied. More battery power or backup supply would have to be studied in the Optimization Studio.`)
  }
  if (d.considerations.length === 0) d.considerations.push(seg`The GridWise plan shows no outage, peak plateau, EV saving or shed load to act on.`)
  d.unavailable.push(seg`GridWise does not know the campus’s buildings, devices or how they can be controlled, and it controls no equipment.`)
  d.links = workspaceLinks(context)
  d.followUps.push('Why did the bill change?', 'Which loads were protected during an outage?')
  return d
}

// ---------------------------------------------------------------------------------------
// What-if: genuine comparisons and grounded Studio links, never predictions
// ---------------------------------------------------------------------------------------

const BATTERY_STEP = 50
const GRID_STEP = 10

export function whatIf({ run, context, E, parsed, others }: BuildInput): Draft {
  const d = empty()
  const topics = parsed.whatIf ?? []
  d.title = seg`What if the inputs change?`
  d.summary = seg`The Copilot does not predict results: only a new optimization run can show the effect of a change. The links below open the Optimization Studio with the change filled in; nothing runs until you press Run optimization there.`
  const amount = parsed.amount

  if (topics.includes('battery')) {
    const cap = E.field('scenario.battery.capacity_kwh', 'Battery capacity', 'kWh', { decimals: 0 })
    const current = run.scenario.battery.capacity_kwh
    const requested = amount?.unit === 'kWh' ? amount.value : Math.round((current * 1.5) / BATTERY_STEP) * BATTERY_STEP
    d.facts.push(seg`Battery capacity in this scenario: ${cap}.`)
    const link = whatIfStudioLink(context, run, { batteryCapacity: requested } satisfies Overrides)
    d.links.push(link ? { label: `${amount?.unit === 'kWh' ? 'Try' : 'Example: try'} battery capacity ${requested.toLocaleString('en-IN')} kWh in the Studio`, to: link } : { label: 'Open the Optimization Studio', to: '/studio' })
  }
  if (topics.includes('grid')) {
    const limit = E.field('scenario.grid.max_import_kw', 'Grid import limit', 'kW', { decimals: 0 })
    const current = run.scenario.grid.max_import_kw
    const requested = amount?.unit === 'kW' ? amount.value : Math.max(100, Math.round((current * 0.75) / GRID_STEP) * GRID_STEP)
    d.facts.push(seg`Grid import limit in this scenario: ${limit}. The rule-based without GridWise does not obey this limit; the optimizer does.`)
    const link = whatIfStudioLink(context, run, { gridLimit: requested } satisfies Overrides)
    d.links.push(link ? { label: `${amount?.unit === 'kW' ? 'Try' : 'Example: try'} a grid import limit of ${requested.toLocaleString('en-IN')} kW in the Studio`, to: link } : { label: 'Open the Optimization Studio', to: '/studio' })
  }
  if (topics.includes('solar')) {
    const pct = amount?.unit === '%' ? amount.value : 30
    const scale = amount?.unit === '%' && amount.direction === 'up' ? 1 + pct / 100 : 1 - pct / 100
    const link = whatIfStudioLink(context, run, { solarScale: Math.round(scale * 100) / 100 } satisfies Overrides)
    d.links.push(link ? { label: `${amount?.unit === '%' ? 'Try' : 'Example: try'} solar at ${Math.round(scale * 100)}% of its forecast in the Studio`, to: link } : { label: 'Open the Optimization Studio', to: '/studio' })
    const a = others.normal_day
    const dd = others.solar_disruption
    if (a && dd) {
      const solarA = E.other('normal_day', 'resilience.scenario.solar_generation_available_kwh', 'Solar available, preset A', 'kWh', { decimals: 0 })
      const solarD = E.other('solar_disruption', 'resilience.scenario.solar_generation_available_kwh', 'Solar available, preset D', 'kWh', { decimals: 0 })
      const billA = E.other('normal_day', 'optimized_metrics.total_billed_cost_inr', 'Total billed cost, preset A, optimized', 'INR')
      const billD = E.other('solar_disruption', 'optimized_metrics.total_billed_cost_inr', 'Total billed cost, preset D, optimized', 'INR')
      const co2A = E.other('normal_day', 'optimized_metrics.carbon_emissions_kg', 'Emissions, preset A, optimized', 'kg', { decimals: 0 })
      const co2D = E.other('solar_disruption', 'optimized_metrics.carbon_emissions_kg', 'Emissions, preset D, optimized', 'kg', { decimals: 0 })
      d.facts.push(seg`A genuine comparison already exists: preset D reduces solar in part of the day. Solar available falls from ${solarA} (preset A) to ${solarD} (preset D); the optimized bill goes from ${billA} to ${billD} and emissions from ${co2A} to ${co2D}.`)
    } else {
      d.facts.push(seg`Preset D (solar disruption) shows a genuine reduced-solar day; its results are not loaded in this session. Open Analytics to load all five presets.`)
      d.links.push({ label: 'Open the five-preset comparison in Analytics', to: '/analytics#scenarios' })
    }
  }
  d.unavailable.push(seg`Results for changed inputs are not available until they are run. The Copilot never runs an optimization by itself.`)
  d.followUps.push('Summarize the current scenario in simple language.')
  return d
}

// ---------------------------------------------------------------------------------------
// Honest refusals and clarification
// ---------------------------------------------------------------------------------------

const UNSUPPORTED_TEXT: Record<UnsupportedTopic, string> = {
  live: 'GridWise has no live data, telemetry or sensor readings. Everything here is a simulated day solved by the optimizer.',
  devices: 'GridWise has no list of campus buildings or devices. Demand is a campus total split into a critical and a flexible share.',
  control: 'GridWise controls no equipment. It can only explain simulated schedules.',
  forecast: 'GridWise has no history, trends, forecasts of future days or confidence levels. Each scenario is one simulated day.',
  export: 'The model has no grid export: the campus can only import from the grid.',
  shifting: 'The model cannot shift flexible load to other hours: flexible load can only be shed (left unserved).',
  attribution: 'The model does not say which source supplied which load: the energy balance is a campus-wide total.',
}

export function unsupported({ parsed, context }: BuildInput): Draft {
  const d = empty()
  d.status = 'unsupported'
  d.title = seg`Not available from this simulation`
  d.summary = seg`The question asks for something the simulation does not contain, so it is not answered rather than guessed.`
  d.unavailable.push([UNSUPPORTED_TEXT[parsed.unsupported ?? 'live']])
  d.links = workspaceLinks(context)
  d.followUps.push('Summarize the current scenario in simple language.', 'Which loads were protected during an outage?', 'What operational actions should the campus operator consider?')
  return d
}

export function clarify(): Draft {
  const d = empty()
  d.status = 'clarify'
  d.title = seg`I can’t match that question`
  d.summary = seg`The Copilot answers questions about the battery, solar, the bill and peak, carbon, load protection, without GridWise against with GridWise, the objective, what-if changes and operator considerations. It also explains energy terms, what GridWise does, how to use each workspace, and its limits. Short follow-ups such as “and at the baseline?” keep your last topic. Try one of these:`
  d.unavailable.push(seg`Questions outside the simulation’s data are not answered rather than guessed.`)
  d.followUps.push(
    'Summarize the current scenario in simple language.',
    'Why did the battery charge or discharge at this hour?',
    'Why did the bill change?',
    'Which loads were protected during an outage?',
    'What is a demand charge?',
    'How do I use the Digital Twin?',
  )
  return d
}
