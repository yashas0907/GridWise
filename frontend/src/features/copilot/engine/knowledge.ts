/**
 * Answers that explain GridWise itself: what it is, what its terms mean, how to use each
 * workspace, what it cannot know, and how solar behaved. Like every answer, literal text holds
 * no digits; any number comes from the run as evidence, so it is traceable to a field.
 */
import { seg, type Segment } from './evidence'
import type { BuildInput, Draft } from './answers'
import { workspaceLinks } from './links'

const empty = (): Draft => ({ status: 'answered', title: [], summary: [], facts: [], math: [], considerations: [], unavailable: [], links: [], followUps: [] })
const other = (v: string) => (v === 'optimized' ? 'baseline' : 'optimized')
/** How the interface names each schedule: the GridWise plan, or the run without GridWise. */
const planName = (v: string) => (v === 'optimized' ? 'GridWise plan' : 'no-GridWise run')

// ---------------------------------------------------------------------------------------
// What GridWise is
// ---------------------------------------------------------------------------------------

export function about({ context, E }: BuildInput): Draft {
  const d = empty()
  const peak = E.field('improvement.peak_grid_demand_kw.improvement_percent', 'Peak grid demand improvement, optimized against baseline', '%')
  const bill = E.field('improvement.total_billed_cost_inr.improvement_percent', 'Billed cost improvement, optimized against baseline', '%')
  d.title = seg`What GridWise does`
  d.summary = seg`GridWise plans a full simulated day of campus energy: how much to import from the grid, how to use solar, when to charge and discharge the battery, and when to charge the EV fleet. A mathematical optimizer makes the plan; a simple rule-based without GridWise shows what would happen without it.`
  d.facts.push(
    seg`For the scenario on screen, the GridWise plan improves peak grid demand by ${peak} and the bill by ${bill} against the no-GridWise run (a negative value means it got worse).`,
    seg`When the grid fails, the optimizer protects essential load first, then flexible load and EV charging, then cost.`,
    seg`Everything is a simulation on synthetic campus data. GridWise is not connected to any real equipment.`,
  )
  d.links = [
    { label: 'Open the Command Center', to: '/command' },
    { label: 'Explore the campus in the Digital Twin', to: '/twin' },
    { label: 'See a grid outage in the Resilience Center', to: '/resilience' },
  ]
  d.followUps.push('Summarize the current scenario in simple language.', 'How do I use the Digital Twin?', 'What is a demand charge?')
  void context
  return d
}

// ---------------------------------------------------------------------------------------
// Glossary
// ---------------------------------------------------------------------------------------

export type Term =
  | 'kw' | 'demand_charge' | 'peak' | 'tariff' | 'soc' | 'curtailment' | 'critical' | 'flexible' | 'shedding'
  | 'baseline' | 'optimizer' | 'carbon' | 'outage' | 'cycles' | 'ev_window' | 'bus' | 'unserved'

export const TERMS: Array<[Term, RegExp]> = [
  ['kw', /\b(kw vs kwh|kwh vs kw|difference between kw and kwh|kw and kwh|kilowatt[- ]hours?|what is a? ?kwh|what is a? ?kw)\b/],
  ['demand_charge', /\bdemand charges?\b/],
  ['soc', /\b(state of charge|soc)\b/],
  ['curtailment', /\bcurtail\w*/],
  ['shedding', /\b(load shedding|shed\w*)\b/],
  ['critical', /\bcritical (load|loads|buildings?)\b/],
  ['flexible', /\bflexible (load|loads|buildings?)\b/],
  ['baseline', /\bbaseline\b/],
  ['optimizer', /\b(optimi[sz]er|milp|mixed[- ]integer|linear program\w*|highs|optimi[sz]ation)\b/],
  ['carbon', /\b(carbon intensity|emission factor|carbon)\b/],
  ['outage', /\b(grid outage|outage|blackout)\b/],
  ['cycles', /\b(full cycles?|equivalent full cycles?|battery cycles?|cycles?)\b/],
  ['ev_window', /\b(ev (charging )?window|ev deadline|plug(ged)?[- ]in)\b/],
  ['bus', /\b(campus bus|switchyard|bus)\b/],
  ['unserved', /\b(unserved|not served)\b/],
  ['peak', /\b(peak demand|peak)\b/],
  ['tariff', /\b(tariff|time[- ]of[- ]use|price per kwh)\b/],
]

export function glossary({ run, context, E, parsed }: BuildInput): Draft {
  const d = empty()
  const v = context.view
  const term = parsed.term ?? 'kw'
  const line = (...parts: Segment[][]) => parts.forEach((p) => d.facts.push(p))
  switch (term) {
    case 'kw':
      d.title = seg`kW and kWh`
      d.summary = seg`A kilowatt (kW) is power: how fast energy flows at one moment. A kilowatt-hour (kWh) is energy: power kept up over time. One kW for one hour is one kWh.`
      line(seg`GridWise schedules in one-hour steps, so each hourly kW value is also the kWh moved in that hour.`)
      break
    case 'demand_charge': {
      const rate = E.field('scenario.billing.demand_charge_inr_per_kw', 'Demand charge rate', 'INR/kW')
      const peak = E.field(`${v}_metrics.peak_grid_demand_kw`, `Peak grid import, ${v}`, 'kW')
      const charge = E.field(`${v}_metrics.demand_charge_inr`, `Demand charge, ${v}`, 'INR')
      d.title = seg`Peak charge`
      d.summary = seg`A peak charge bills the single highest hour of grid import, not the total energy. Lowering the peak lowers it, even if total energy stays the same.`
      d.math.push(seg`In this scenario: rate ${rate} × peak ${peak}; the backend reports ${charge}.`)
      break
    }
    case 'peak': {
      const peak = E.field(`${v}_metrics.peak_grid_demand_kw`, `Peak grid import, ${v}`, 'kW')
      d.title = seg`Peak grid demand`
      d.summary = seg`Peak grid demand is the highest grid import in any hour of the day. It sets the peak charge and the strain on the grid connection.`
      line(seg`The ${planName(v)}’s peak is ${peak}.`)
      break
    }
    case 'tariff': {
      const hour = E.hour()
      const price = E.field(`scenario.tariff_inr_per_kwh[${context.hour}]`, 'Tariff at the selected hour', 'INR/kWh')
      d.title = seg`Tariff`
      d.summary = seg`The price is the price of each kWh imported from the grid. It changes by hour in these scenarios, so importing in cheap hours and using the battery in expensive ones lowers the energy charge.`
      line(seg`At ${hour} the price is ${price}.`)
      break
    }
    case 'soc': {
      const cap = E.field('scenario.battery.capacity_kwh', 'Battery capacity', 'kWh')
      const min = E.field('scenario.battery.min_soc_fraction', 'Minimum state of charge', 'fraction')
      const max = E.field('scenario.battery.max_soc_fraction', 'Maximum state of charge', 'fraction')
      d.title = seg`State of charge`
      d.summary = seg`State of charge is how much energy the battery holds, as kWh or as a share of its capacity. The optimizer keeps it between a lower and an upper limit to protect the battery.`
      line(seg`This battery holds up to ${cap}; it is kept between ${min} and ${max} of that.`)
      break
    }
    case 'curtailment': {
      const curt = E.field(`${v}_metrics.solar_curtailed_kwh`, `Solar curtailed, ${v}`, 'kWh')
      d.title = seg`Solar curtailment`
      d.summary = seg`Curtailment is solar energy the panels could produce but the campus does not use, because demand and the battery cannot absorb it and the model has no grid export.`
      line(seg`The ${planName(v)} curtails ${curt} over the day.`)
      break
    }
    case 'critical':
    case 'flexible':
    case 'shedding':
    case 'unserved': {
      const crit = E.field(`resilience.${v}.critical_load_served_percentage`, `Critical load served, ${v}`, '%')
      const flex = E.field(`resilience.${v}.flexible_load_served_percentage`, `Flexible load served, ${v}`, '%')
      d.title = term === 'shedding' ? seg`Pausing power` : term === 'unserved' ? seg`Unserved energy` : term === 'critical' ? seg`Essential load` : seg`Flexible load`
      d.summary = seg`Campus demand is split into essential load, which must keep running (for example safety systems), and flexible load, which can be left not supplied when supply runs short. Leaving load not supplied is called pausing power; the energy not delivered is not supplied energy.`
      line(seg`In the ${planName(v)}, ${crit} of essential load and ${flex} of flexible load is served.`)
      d.unavailable.push(seg`GridWise does not know which buildings or devices make up each share: demand is a campus total.`)
      break
    }
    case 'baseline':
      d.title = seg`Without GridWise`
      d.summary = seg`Without GridWise, the campus runs on simple fixed rules: it reacts hour by hour (charge from surplus solar, discharge when short) without planning ahead. It is the reference the optimized plan is compared with.`
      break
    case 'optimizer': {
      const stages = E.field('solver.priority_stages.length', 'Priority stages solved', 'count')
      d.title = seg`The optimizer`
      d.summary = seg`GridWise uses a mixed-integer linear program solved with HiGHS through SciPy. It plans all hours of the day at once, under physical limits for the grid, the battery, solar and the EV fleet.`
      line(seg`In resilience scenarios it solves in priority order: essential load first, then flexible load and EV charging, then the end-of-day battery, then cost. This run solved ${stages}.`)
      break
    }
    case 'carbon': {
      const kg = E.field(`${v}_metrics.carbon_emissions_kg`, `Carbon emissions, ${v}`, 'kg')
      d.title = seg`Carbon intensity and emissions`
      d.summary = seg`Carbon intensity is how much CO₂e each kWh from the grid carries, which changes by hour. Emissions are grid import multiplied by that intensity, hour by hour. Solar and the battery add none directly, but battery losses must be replaced from somewhere.`
      line(seg`The ${planName(v)} emits ${kg} over the day.`)
      break
    }
    case 'outage': {
      const crit = E.field(`resilience.${v}.critical_load_served_percentage`, `Critical load served, ${v}`, '%')
      d.title = seg`Grid outage`
      d.summary = seg`During a grid outage the campus cannot import at all, so only solar and the battery supply it. The optimizer charges the battery ahead of time and serves essential load first.`
      line(seg`In this scenario the ${planName(v)} serves ${crit} of essential load.`)
      d.links = [{ label: 'Watch the outage in the Resilience Center', to: '/resilience' }]
      break
    }
    case 'cycles': {
      const cycles = E.field(`${v}_metrics.battery_equivalent_full_cycles`, `Equivalent full cycles, ${v}`, 'weight')
      d.title = seg`Equivalent full cycles`
      d.summary = seg`Equivalent full cycles count battery use: the energy discharged divided by the battery’s capacity. More cycles mean more wear, which the model prices as a cost.`
      line(seg`The ${planName(v)} uses ${cycles} cycles.`)
      break
    }
    case 'ev_window': {
      const from = E.field('scenario.ev.available_from_hour', 'EV fleet plugged in from', 'clock')
      const to = E.field('scenario.ev.deadline_hour', 'EV charging deadline', 'clock')
      const need = E.field('scenario.ev.required_energy_kwh', 'EV energy required', 'kWh')
      d.title = seg`EV charging window`
      d.summary = seg`The EV fleet can only charge while plugged in, and must receive its required energy before the deadline. The optimizer chooses which hours inside that window to charge in.`
      line(seg`Here the fleet is plugged in from ${from} until ${to} and needs ${need}.`)
      break
    }
    case 'bus':
      d.title = seg`Campus bus`
      d.summary = seg`The campus bus (the switchyard in the Digital Twin) is the balance point: grid import, solar used and battery discharge flow in; building load, EV charging and battery charging flow out. Every hour, in equals out.`
      d.unavailable.push(seg`The model balances totals; it does not say which source supplied which building.`)
      break
  }
  if (d.links.length === 0) d.links = workspaceLinks(context)
  d.followUps.push('Summarize the current scenario in simple language.', `How does the ${planName(other(v))} compare?`)
  void run
  return d
}

// ---------------------------------------------------------------------------------------
// How to use each workspace
// ---------------------------------------------------------------------------------------

export type Workspace = 'command' | 'twin' | 'studio' | 'resilience' | 'analytics' | 'copilot'

export const WORKSPACE_WORDS: Array<[Workspace, RegExp]> = [
  ['twin', /\b(digital twin|twin|3d|campus view|map)\b/],
  ['studio', /\b(studio|optimi[sz]ation studio|run (the )?optimi[sz]\w*|custom scenario|change (the )?inputs?)\b/],
  ['resilience', /\b(resilience( center)?|outage page)\b/],
  ['analytics', /\b(analytics|export|csv|download|report)\b/],
  ['command', /\b(command center|overview page|dashboard|home page)\b/],
  ['copilot', /\b(copilot|assistant|this chat|ask questions)\b/],
]

const GUIDE: Record<Workspace, { title: string; summary: string; steps: string[]; to: string }> = {
  command: {
    title: 'Using the Command Center',
    summary: 'The Command Center opens with the situation in words, then the headline numbers, the campus and the day hour by hour.',
    steps: ['Pick a scenario from the list at the top, and switch between Optimized and Baseline.', 'Read the sentence under the title: it says what the plan changes and what it costs.', 'Click any equipment on the campus to open it in the Digital Twin, or press Play to step through the day.'],
    to: '/command',
  },
  twin: {
    title: 'Using the Digital Twin',
    summary: 'The Digital Twin shows the campus and how energy moves through it, hour by hour.',
    steps: ['Drag to rotate the campus, scroll or pinch to zoom, and use the camera buttons (or the plus, minus and arrow keys) for the same.', 'Click equipment, or choose it in the list, to inspect it in both schedules; the camera focuses on it.', 'Use the timeline under the campus to change the hour or play the day; switch to the map view if you prefer a flat diagram.'],
    to: '/twin',
  },
  studio: {
    title: 'Using the Optimization Studio',
    summary: 'The Studio lets you change the scenario’s inputs and run the optimizer on your own version.',
    steps: ['Choose a base scenario, then change solar, demand, the battery, the grid or the EV fleet.', 'Press Run optimization: nothing runs while you edit.', 'Read the dispatch board and the comparison with the base scenario; hover an hour to inspect it.'],
    to: '/studio',
  },
  resilience: {
    title: 'Using the Resilience Center',
    summary: 'The Resilience Center shows what happens when the grid fails: what keeps running and what is shed.',
    steps: ['Pick an outage scenario from the cards at the top.', 'Press Play the outage to step through it on both campuses side by side.', 'Read the comparison table and the priority proof below for the full numbers.'],
    to: '/resilience',
  },
  analytics: {
    title: 'Using Analytics',
    summary: 'Analytics compares the whole day in depth: energy flows, cost, carbon, resilience and all five scenarios.',
    steps: ['Pick a scenario and jump to a section with the bar under the controls.', 'Every chart has a table version, and the Exports section downloads the data.'],
    to: '/analytics',
  },
  copilot: {
    title: 'Using the Copilot',
    summary: 'The Copilot answers questions about the results on screen using fixed rules. Every number links to the field it came from.',
    steps: ['Ask in your own words, or pick a suggested question.', 'Follow-ups such as “and at eight in the evening?” keep the topic of your last question.', 'Open Evidence under an answer to see each value and its source field.'],
    to: '/copilot',
  },
}

export function howTo({ context, parsed }: BuildInput): Draft {
  const d = empty()
  if (parsed.workspace) {
    const g = GUIDE[parsed.workspace]
    d.title = [g.title]
    d.summary = [g.summary]
    g.steps.forEach((step) => d.facts.push([step]))
    d.links = [{ label: `Open ${g.title.replace('Using ', '')}`, to: g.to }]
  } else {
    d.title = seg`Where to go`
    d.summary = seg`Each workspace answers one question:`
    for (const key of ['command', 'twin', 'studio', 'resilience', 'analytics', 'copilot'] as Workspace[]) d.facts.push([GUIDE[key].summary])
    d.links = workspaceLinks(context)
  }
  d.followUps.push('How do I use the Digital Twin?', 'How do I run my own scenario?', 'What does GridWise do?')
  return d
}

// ---------------------------------------------------------------------------------------
// Limits and assumptions
// ---------------------------------------------------------------------------------------

export function limits({ run, context, E }: BuildInput): Draft {
  const d = empty()
  d.title = seg`What these results can and cannot tell you`
  d.summary = seg`GridWise simulates one day on synthetic campus data and optimizes it. It is a planning and explanation tool: it controls no equipment.`
  d.facts.push(
    seg`All demand, solar, price and carbon values are synthetic scenario data, not measurements.`,
    seg`Every GridWise plan is checked independently against the physics (energy balance, battery limits, grid limit) before it is shown.`,
  )
  // The backend's own assumption records, quoted as evidence. Ones that only restate the
  // simulation disclaimer are left to the sentences above.
  run.assumptions
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => !/\b(live|real[- ]time|telemetry|AI)\b/i.test(a.description))
    .slice(0, 4)
    .forEach(({ a, i }) => {
      const text = E.field(`assumptions[${i}].description`, `Assumption: ${a.name.replace(/_/g, ' ')}`, 'text')
      d.facts.push(seg`Assumption: ${text}`)
    })
  d.unavailable.push(
    seg`No measurements from campus equipment, no history and no forecasts of future days.`,
    seg`No grid export, and flexible load can be shed but not shifted to other hours.`,
    seg`No list of real buildings or devices, and no attribution of which source supplied which building.`,
  )
  d.links = [{ label: 'See every assumption in Analytics', to: '/analytics#assumptions' }]
  d.followUps.push('What does GridWise do?', 'How does the optimizer decide?')
  void context
  return d
}

// ---------------------------------------------------------------------------------------
// Solar
// ---------------------------------------------------------------------------------------

export function solar({ context, E }: BuildInput): Draft {
  const d = empty()
  const v = context.view
  const m = `${v}_metrics`
  const s = `${v}_schedule`
  const h = context.hour
  const available = E.field(`${m}.total_solar_generation_kwh`, 'Solar available over the day', 'kWh')
  const used = E.field(`${m}.solar_utilized_kwh`, `Solar used, ${v}`, 'kWh')
  const curtailed = E.field(`${m}.solar_curtailed_kwh`, `Solar curtailed, ${v}`, 'kWh')
  const share = E.field(`${m}.solar_share_of_consumption`, `Solar share of consumption, ${v}`, 'fraction')
  const hour = E.hour()
  const usedHour = E.field(`${s}.solar_used_kw[${h}]`, 'Solar used at the selected hour', 'kW')
  const curtHour = E.field(`${s}.solar_curtailed_kw[${h}]`, 'Solar curtailed at the selected hour', 'kW')
  d.title = seg`Solar in the ${planName(v)}`
  d.summary = seg`Of ${available} of solar available over the day, the ${planName(v)} uses ${used} and wastes ${curtailed}. Solar covers ${share} of what the campus consumes.`
  d.facts.push(seg`At ${hour}, solar supplies ${usedHour} and ${curtHour} is wasted.`)
  d.math.push(seg`Solar used + solar wasted = solar available, every hour (the backend checks this balance).`)
  d.unavailable.push(seg`The model has no grid export, so surplus solar that the campus and the battery cannot absorb is wasted.`)
  d.links = workspaceLinks(context, 'energy')
  d.followUps.push('Why did the battery charge or discharge at this hour?', 'What is solar curtailment?')
  return d
}
