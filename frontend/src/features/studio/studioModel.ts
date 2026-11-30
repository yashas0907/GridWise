/**
 * The Optimization Studio's scenario model. Pure functions only:
 *
 * - controls: the values a user can change, each with a UI range that stays inside the
 *   backend's own validation limits (checked against API_BOUNDS by the tests);
 * - building the exact scenario and request the backend receives, from a base scenario the
 *   backend returned;
 * - the backend's cross-field rules, checked before submission so an invalid request is not
 *   sent (the backend still validates everything);
 * - the compact URL form of a draft;
 * - input summaries (sums of the inputs, not predictions) and schedule-based explanation
 *   sentences built only from a response's values.
 *
 * It does not optimize anything: every result comes from POST /api/optimization/run.
 */
import { API_BOUNDS } from '../../api/schema.bounds.gen'
import type { CampusScenario, MetricComparison, OptimizationRunRequest, OptimizationRunResponse } from '../../api/types'
import { isNegligibleChange } from '../../design/delta'
import { formatEnergy, formatHour, formatHourSpans, formatInr, formatNumber, formatPercent, formatPower } from '../../domain/format'
import { compareValues, type Change } from '../../domain/resilience'

// ---------------------------------------------------------------------------------------
// Bases
// ---------------------------------------------------------------------------------------

export type StudioBaseId = 'normal_day' | 'default'

export interface StudioBase {
  id: StudioBaseId
  label: string
  /** How this base behaves, in one sentence. */
  behaviour: string
  /** The request that runs this base unchanged (shares its cache entry with other workspaces). */
  request: OptimizationRunRequest
}

export const STUDIO_BASES: Record<StudioBaseId, StudioBase> = {
  normal_day: {
    id: 'normal_day',
    label: 'A - Normal campus day',
    behaviour:
      'Pausing power is allowed: if there is not enough power, GridWise pauses less urgent use first, keeps essential buildings on as long as possible, and reports exactly how much was paused.',
    request: { preset: 'normal_day' },
  },
  default: {
    id: 'default',
    label: 'Default campus day',
    behaviour:
      'Pausing power is not allowed: every kWh must be delivered, so a scenario where that is impossible (for example a blackout) is reported as impossible.',
    request: {},
  },
}

export const DEFAULT_STUDIO_BASE: StudioBaseId = 'normal_day'

export function parseBase(value: string | null): StudioBaseId | null {
  return value === 'normal_day' || value === 'default' ? value : null
}

// ---------------------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------------------

export interface StudioControls {
  // Solar
  solarScale: number
  solarReductionHours: number[]
  solarReductionFactor: number
  // Demand
  demandScale: number
  criticalShare: number
  // Battery
  batteryCapacity: number
  chargePower: number
  dischargePower: number
  initialSoc: number
  endOfDayAtLeastInitial: boolean
  wearCost: number
  // EV charging
  evEnergy: number
  evPower: number
  evFrom: number
  evDeadline: number
  // Grid and outages
  gridLimit: number
  outageHours: number[]
  loadShedding: boolean
  // Price and carbon
  tariffScale: number
  demandCharge: number
  carbonScale: number
  // Objectives
  energyWeight: number
  demandWeight: number
  carbonPrice: number
  // Advanced
  chargeWindowStart: number
  chargeWindowEnd: number
  dischargeWindowStart: number
  dischargeWindowEnd: number
  chargeEfficiency: number
  dischargeEfficiency: number
  minSoc: number
  maxSoc: number
}

export type ControlKey = keyof StudioControls
type KeysOf<T> = { [K in ControlKey]: StudioControls[K] extends T ? K : never }[ControlKey]
export type NumberKey = KeysOf<number>
export type HoursKey = KeysOf<number[]>
export type BoolKey = KeysOf<boolean>

export type ControlGroup = 'solar' | 'demand' | 'battery' | 'ev' | 'grid' | 'price' | 'objectives' | 'advanced'

export const GROUPS: Array<{ id: ControlGroup; title: string; summary: string }> = [
  { id: 'solar', title: 'Solar', summary: 'How many panels, and any cloudy hours.' },
  { id: 'demand', title: 'Buildings', summary: 'How much power the buildings need, and how much of it is essential.' },
  { id: 'battery', title: 'Battery', summary: 'Size, speed, how full it starts, and wear cost.' },
  { id: 'ev', title: 'Electric cars', summary: 'How much charge the cars need, charger speed, and when they are plugged in.' },
  { id: 'grid', title: 'Grid and blackouts', summary: 'How much the grid can supply, blackout hours, and whether power may be paused.' },
  { id: 'price', title: 'Prices and carbon', summary: 'Electricity price, peak charge, and how much carbon the grid emits.' },
  { id: 'objectives', title: 'What GridWise cares about', summary: 'How much weight GridWise gives each goal. Never changes the bill.' },
  { id: 'advanced', title: 'Advanced', summary: 'The simple rules used without GridWise, battery losses and safe charge levels.' },
]

/**
 * Where a control's submitted value is validated by the backend.
 * - value: the control's value is sent as this field (fractions stay fractions).
 * - scale: the control multiplies the 24 hourly values of this list field.
 */
export interface ApiTarget {
  field: string
  as: 'value' | 'scale'
}

export interface NumberSpec {
  kind: 'number'
  key: NumberKey
  group: ControlGroup
  label: string
  unit?: string
  /** UI interaction limits, inside the backend's limits; NOT the backend's validation. */
  min: number
  max: number
  step: number
  /** Shown as a percentage (the value itself is a 0-1 fraction). */
  percent?: boolean
  description: string
  api: ApiTarget
}

export interface HoursSpec {
  kind: 'hours'
  key: HoursKey
  group: ControlGroup
  label: string
  selectedMeaning: string
  tone: 'danger' | 'warning'
  description: string
  api: ApiTarget
}

export interface BoolSpec {
  kind: 'bool'
  key: BoolKey
  group: ControlGroup
  label: string
  onText: string
  offText: string
  description: string
  api: ApiTarget
}

export type ControlSpec = NumberSpec | HoursSpec | BoolSpec

const n = (spec: Omit<NumberSpec, 'kind'>): NumberSpec => ({ kind: 'number', ...spec })

/** Every Studio control, in display order. Ranges are the CTO-approved interaction limits. */
export const CONTROL_SPECS: ControlSpec[] = [
  n({
    key: 'solarScale', group: 'solar', label: 'Amount of solar panels', unit: '×', min: 0.5, max: 2, step: 0.05,
    description: 'More or fewer solar panels: 2× means twice as many.',
    api: { field: 'CampusScenario.solar_generation_kw', as: 'scale' },
  }),
  {
    kind: 'hours', key: 'solarReductionHours', group: 'solar', label: 'Cloudy hours', selectedMeaning: 'cloudy', tone: 'warning',
    description: 'Hours when clouds block part of the sun.',
    api: { field: 'CampusScenario.solar_multiplier', as: 'value' },
  },
  n({
    key: 'solarReductionFactor', group: 'solar', label: 'Sun left in those hours', unit: '%', min: 0, max: 1, step: 0.05, percent: true,
    description: 'How much of the normal sunshine is left in the cloudy hours.',
    api: { field: 'CampusScenario.solar_multiplier', as: 'value' },
  }),
  n({
    key: 'demandScale', group: 'demand', label: 'Power the buildings need', unit: '×', min: 0.5, max: 2, step: 0.05,
    description: 'More or less power for the buildings every hour. Cars are set separately.',
    api: { field: 'CampusScenario.building_demand_kw', as: 'scale' },
  }),
  n({
    key: 'criticalShare', group: 'demand', label: 'Share that is essential', unit: '%', min: 0, max: 1, step: 0.05, percent: true,
    description: 'Labs, servers and safety systems. Essential power is cut last; other use can be paused, but not moved to another hour.',
    api: { field: 'ResilienceSpec.critical_load_fraction', as: 'value' },
  }),
  n({
    key: 'batteryCapacity', group: 'battery', label: 'Battery size', unit: 'kWh', min: 50, max: 3200, step: 50,
    description: 'How much energy the battery can hold.',
    api: { field: 'BatterySpec.capacity_kwh', as: 'value' },
  }),
  n({
    key: 'chargePower', group: 'battery', label: 'Fastest filling speed', unit: 'kW', min: 0, max: 800, step: 10,
    description: 'How fast it can fill. 0 kW means it never fills.',
    api: { field: 'BatterySpec.max_charge_kw', as: 'value' },
  }),
  n({
    key: 'dischargePower', group: 'battery', label: 'Fastest giving speed', unit: 'kW', min: 0, max: 800, step: 10,
    description: 'How fast it can give power. 0 kW means it never gives any.',
    api: { field: 'BatterySpec.max_discharge_kw', as: 'value' },
  }),
  n({
    key: 'initialSoc', group: 'battery', label: 'How full at midnight', unit: '%', min: 0, max: 1, step: 0.05, percent: true,
    description: 'How full the battery starts the day. Must be inside the safe range (Advanced).',
    api: { field: 'BatterySpec.initial_soc_fraction', as: 'value' },
  }),
  {
    kind: 'bool', key: 'endOfDayAtLeastInitial', group: 'battery', label: 'End the day at least as full as it started', onText: 'Required', offText: 'Not required',
    description: 'Stops a plan looking cheaper just by draining the battery and leaving it empty for tomorrow.',
    api: { field: 'BatterySpec.end_of_day_soc_at_least_initial', as: 'value' },
  },
  n({
    key: 'wearCost', group: 'battery', label: 'Battery wear and tear', unit: '₹/kWh', min: 0, max: 20, step: 0.5,
    description: 'An assumed cost for each kWh through the battery. Counted in running cost, never in the bill.',
    api: { field: 'BatterySpec.wear_cost_inr_per_kwh', as: 'value' },
  }),
  n({
    key: 'evEnergy', group: 'ev', label: 'Charge the cars need', unit: 'kWh', min: 0, max: 1200, step: 10,
    description: 'Must be possible in the time the cars are plugged in, at the charger speed.',
    api: { field: 'EVChargingSpec.required_energy_kwh', as: 'value' },
  }),
  n({
    key: 'evPower', group: 'ev', label: 'Charger power', unit: 'kW', min: 10, max: 300, step: 5,
    description: 'All the chargers together.',
    api: { field: 'EVChargingSpec.max_charge_kw', as: 'value' },
  }),
  n({
    key: 'evFrom', group: 'ev', label: 'Plugged in from', unit: 'h', min: 0, max: 23, step: 1,
    description: 'When the cars arrive and can start charging.',
    api: { field: 'EVChargingSpec.available_from_hour', as: 'value' },
  }),
  n({
    key: 'evDeadline', group: 'ev', label: 'Charged by', unit: 'h', min: 1, max: 24, step: 1,
    description: 'When the cars must be fully charged.',
    api: { field: 'EVChargingSpec.deadline_hour', as: 'value' },
  }),
  n({
    key: 'gridLimit', group: 'grid', label: 'Most the grid can supply', unit: 'kW', min: 100, max: 1500, step: 10,
    description: 'GridWise never takes more than this. The simple rules may break it; if they do, the results say so.',
    api: { field: 'GridSpec.max_import_kw', as: 'value' },
  }),
  {
    kind: 'hours', key: 'outageHours', group: 'grid', label: 'Blackout hours', selectedMeaning: 'blackout', tone: 'danger',
    description: 'No grid power at all in these hours. GridWise knows they are coming; the simple rules only react.',
    api: { field: 'GridSpec.availability', as: 'value' },
  },
  {
    kind: 'bool', key: 'loadShedding', group: 'grid', label: 'Allow pausing power when short', onText: 'Allowed', offText: 'Not allowed',
    description: 'Allowed: when power runs short, GridWise pauses as little as possible, essentials last, and tells you how much. Not allowed: everything must be powered, or the plan is impossible.',
    api: { field: 'ResilienceSpec.allow_load_shedding', as: 'value' },
  },
  n({
    key: 'tariffScale', group: 'price', label: 'Electricity price', unit: '×', min: 0.5, max: 2, step: 0.05,
    description: 'Makes every hour cheaper or dearer; cheap and expensive hours stay the same.',
    api: { field: 'CampusScenario.tariff_inr_per_kwh', as: 'scale' },
  }),
  n({
    key: 'demandCharge', group: 'price', label: 'Peak charge', unit: '₹/kW', min: 0, max: 100, step: 1,
    description: 'Charged for each kW of the day’s highest grid use. An assumption, not a real price.',
    api: { field: 'BillingSpec.demand_charge_inr_per_kw', as: 'value' },
  }),
  n({
    key: 'carbonScale', group: 'price', label: 'Grid carbon', unit: '×', min: 0.5, max: 2, step: 0.05,
    description: 'Makes grid electricity dirtier or cleaner in every hour.',
    api: { field: 'CampusScenario.grid_carbon_kg_per_kwh', as: 'scale' },
  }),
  n({
    key: 'energyWeight', group: 'objectives', label: 'Care about the energy bill', min: 0, max: 10, step: 0.1,
    description: 'How much GridWise cares about the energy part of the bill. It does not change the price.',
    api: { field: 'OptimizationWeights.energy_cost_weight', as: 'value' },
  }),
  n({
    key: 'demandWeight', group: 'objectives', label: 'Care about the peak charge', min: 0, max: 10, step: 0.1,
    description: 'How much GridWise cares about the peak charge (the day’s highest grid use).',
    api: { field: 'OptimizationWeights.demand_charge_weight', as: 'value' },
  }),
  n({
    key: 'carbonPrice', group: 'objectives', label: 'Carbon price', unit: '₹/kg', min: 0, max: 100, step: 1,
    description: 'A pretend price on carbon that nudges GridWise toward cleaner hours. It is never added to the bill.',
    api: { field: 'OptimizationWeights.carbon_price_inr_per_kg', as: 'value' },
  }),
  n({
    key: 'chargeWindowStart', group: 'advanced', label: 'Simple rules: fill battery from', unit: 'h', min: 0, max: 23, step: 1,
    description: 'Without GridWise, the battery fills from the grid in these hours (cheap night power).',
    api: { field: 'HourWindow.start_hour', as: 'value' },
  }),
  n({
    key: 'chargeWindowEnd', group: 'advanced', label: 'Simple rules: fill battery until', unit: 'h', min: 1, max: 24, step: 1,
    description: 'When that filling stops.',
    api: { field: 'HourWindow.end_hour', as: 'value' },
  }),
  n({
    key: 'dischargeWindowStart', group: 'advanced', label: 'Simple rules: use battery from', unit: 'h', min: 0, max: 23, step: 1,
    description: 'Without GridWise, the battery gives power in these hours (the evening rush).',
    api: { field: 'HourWindow.start_hour', as: 'value' },
  }),
  n({
    key: 'dischargeWindowEnd', group: 'advanced', label: 'Simple rules: use battery until', unit: 'h', min: 1, max: 24, step: 1,
    description: 'When that stops.',
    api: { field: 'HourWindow.end_hour', as: 'value' },
  }),
  n({
    key: 'chargeEfficiency', group: 'advanced', label: 'Energy kept when filling', unit: '%', min: 0.5, max: 1, step: 0.01, percent: true,
    description: 'How much of the energy put in actually stays in the battery.',
    api: { field: 'BatterySpec.charge_efficiency', as: 'value' },
  }),
  n({
    key: 'dischargeEfficiency', group: 'advanced', label: 'Energy kept when giving', unit: '%', min: 0.5, max: 1, step: 0.01, percent: true,
    description: 'How much of the stored energy reaches the campus.',
    api: { field: 'BatterySpec.discharge_efficiency', as: 'value' },
  }),
  n({
    key: 'minSoc', group: 'advanced', label: 'Never below', unit: '%', min: 0, max: 0.5, step: 0.05, percent: true,
    description: 'The battery is never emptied below this, to protect it.',
    api: { field: 'BatterySpec.min_soc_fraction', as: 'value' },
  }),
  n({
    key: 'maxSoc', group: 'advanced', label: 'Never above', unit: '%', min: 0.5, max: 1, step: 0.05, percent: true,
    description: 'The battery is never filled above this, to protect it.',
    api: { field: 'BatterySpec.max_soc_fraction', as: 'value' },
  }),
]

export const SPEC_BY_KEY = Object.fromEntries(CONTROL_SPECS.map((spec) => [spec.key, spec])) as Record<ControlKey, ControlSpec>

const SCENARIO_KEYS: ControlKey[] = CONTROL_SPECS.filter(
  (spec) => !spec.api.field.startsWith('OptimizationWeights.') && !spec.api.field.startsWith('HourWindow.'),
).map((spec) => spec.key)
const WEIGHT_KEYS: ControlKey[] = ['energyWeight', 'demandWeight', 'carbonPrice']
const POLICY_KEYS: ControlKey[] = ['chargeWindowStart', 'chargeWindowEnd', 'dischargeWindowStart', 'dischargeWindowEnd']

/** Solar availability used for newly selected reduced hours when the base has none (as in preset D). */
const DEFAULT_REDUCTION_FACTOR = 0.7

/**
 * The baseline's battery windows when no `baseline_policy` is sent. These are backend defaults
 * from backend/app/models/optimization.py (_default_charge_window / _default_discharge_window);
 * they are not published in the OpenAPI document. The Studio sends baseline_policy only when the
 * user changes a window, so an unchanged request always uses the backend's own defaults.
 */
const BACKEND_BASELINE_WINDOWS = { charge: [0, 6], discharge: [18, 22] } as const

function weightDefault(field: string): number {
  const value = API_BOUNDS[`OptimizationWeights.${field}`]?.default
  if (typeof value !== 'number') throw new Error(`No backend default for OptimizationWeights.${field}`)
  return value
}

const hoursWhere = (flags: readonly boolean[]) => flags.flatMap((flag, hour) => (flag ? [hour] : []))

/** The controls exactly as the base scenario sets them. */
export function controlsFromScenario(base: CampusScenario): StudioControls {
  const reduced = hoursWhere(base.solar_multiplier.map((m) => m < 1))
  return {
    solarScale: 1,
    solarReductionHours: reduced,
    solarReductionFactor: reduced.length > 0 ? base.solar_multiplier[reduced[0]] : DEFAULT_REDUCTION_FACTOR,
    demandScale: 1,
    criticalShare: base.resilience.critical_load_fraction,
    batteryCapacity: base.battery.capacity_kwh,
    chargePower: base.battery.max_charge_kw,
    dischargePower: base.battery.max_discharge_kw,
    initialSoc: base.battery.initial_soc_fraction,
    endOfDayAtLeastInitial: base.battery.end_of_day_soc_at_least_initial,
    wearCost: base.battery.wear_cost_inr_per_kwh,
    evEnergy: base.ev.required_energy_kwh,
    evPower: base.ev.max_charge_kw,
    evFrom: base.ev.available_from_hour,
    evDeadline: base.ev.deadline_hour,
    gridLimit: base.grid.max_import_kw,
    outageHours: hoursWhere(base.grid.availability.map((up) => !up)),
    loadShedding: base.resilience.allow_load_shedding,
    tariffScale: 1,
    demandCharge: base.billing.demand_charge_inr_per_kw,
    carbonScale: 1,
    energyWeight: weightDefault('energy_cost_weight'),
    demandWeight: weightDefault('demand_charge_weight'),
    carbonPrice: weightDefault('carbon_price_inr_per_kg'),
    chargeWindowStart: BACKEND_BASELINE_WINDOWS.charge[0],
    chargeWindowEnd: BACKEND_BASELINE_WINDOWS.charge[1],
    dischargeWindowStart: BACKEND_BASELINE_WINDOWS.discharge[0],
    dischargeWindowEnd: BACKEND_BASELINE_WINDOWS.discharge[1],
    chargeEfficiency: base.battery.charge_efficiency,
    dischargeEfficiency: base.battery.discharge_efficiency,
    minSoc: base.battery.min_soc_fraction,
    maxSoc: base.battery.max_soc_fraction,
  }
}

// ---------------------------------------------------------------------------------------
// Changes (overrides) relative to the base
// ---------------------------------------------------------------------------------------

export type Overrides = Partial<StudioControls>

function sameValue(a: StudioControls[ControlKey], b: StudioControls[ControlKey]): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    const x = [...a].sort((p, q) => p - q)
    const y = [...b].sort((p, q) => p - q)
    return x.length === y.length && x.every((value, index) => value === y[index])
  }
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9
  return a === b
}

export function applyOverrides(base: StudioControls, overrides: Overrides): StudioControls {
  return { ...base, ...overrides }
}

/** Keeps only the overrides that actually differ from the base. */
export function normalizeOverrides(base: StudioControls, overrides: Overrides): Overrides {
  const out: Overrides = {}
  for (const key of Object.keys(overrides) as ControlKey[]) {
    const value = overrides[key]
    if (value !== undefined && !sameValue(value, base[key])) (out as Record<ControlKey, unknown>)[key] = value
  }
  return out
}

/** The changed controls, in display order. */
export function changedControls(base: StudioControls, draft: StudioControls): ControlKey[] {
  return CONTROL_SPECS.map((spec) => spec.key).filter((key) => !sameValue(base[key], draft[key]))
}

/** A value as a person reads it, e.g. 1200 -> "1,200 kWh", 0.35 -> "35%", [18,19] -> "18:00–20:00". */
export function formatControl(key: ControlKey, value: StudioControls[ControlKey]): string {
  const spec = SPEC_BY_KEY[key]
  if (spec.kind === 'hours') return Array.isArray(value) && value.length > 0 ? formatHourSpans(value) : 'none'
  if (spec.kind === 'bool') return value ? spec.onText : spec.offText
  const number = value as number
  if (spec.percent) return formatPercent(number * 100, spec.step < 0.05 ? 1 : 0)
  if (spec.unit === 'h') return formatHour(number)
  if (spec.unit === '×') return `${formatNumber(number, 2)}×`
  if (spec.unit === '₹/kWh' || spec.unit === '₹/kW' || spec.unit === '₹/kg') return `${formatInr(number, number % 1 === 0 ? 0 : 1)}/${spec.unit.split('/')[1]}`
  const decimals = spec.step < 1 ? 1 : 0
  return spec.unit ? `${formatNumber(number, decimals)} ${spec.unit}` : formatNumber(number, decimals)
}

// ---------------------------------------------------------------------------------------
// Scenario and request
// ---------------------------------------------------------------------------------------

const scale = (values: readonly number[], factor: number) => values.map((value) => value * factor)

/** The scenario the backend will receive: the base with every control applied. */
export function buildScenario(base: CampusScenario, c: StudioControls, baseLabel: string, changes: ControlKey[]): CampusScenario {
  const reduced = new Set(c.solarReductionHours)
  const outages = new Set(c.outageHours)
  const changeText = changes.map((key) => SPEC_BY_KEY[key].label).join(', ')
  return {
    ...base,
    name: `Studio: based on ${baseLabel}`.slice(0, 100),
    description: `Built in the Optimization Studio from "${baseLabel}". Changed: ${changeText || 'nothing'}.`.slice(0, 1000),
    solar_generation_kw: scale(base.solar_generation_kw, c.solarScale),
    solar_multiplier: Array.from({ length: 24 }, (_, hour) => (reduced.has(hour) ? c.solarReductionFactor : 1)),
    building_demand_kw: scale(base.building_demand_kw, c.demandScale),
    tariff_inr_per_kwh: scale(base.tariff_inr_per_kwh, c.tariffScale),
    grid_carbon_kg_per_kwh: scale(base.grid_carbon_kg_per_kwh, c.carbonScale),
    battery: {
      ...base.battery,
      capacity_kwh: c.batteryCapacity,
      max_charge_kw: c.chargePower,
      max_discharge_kw: c.dischargePower,
      initial_soc_fraction: c.initialSoc,
      end_of_day_soc_at_least_initial: c.endOfDayAtLeastInitial,
      wear_cost_inr_per_kwh: c.wearCost,
      charge_efficiency: c.chargeEfficiency,
      discharge_efficiency: c.dischargeEfficiency,
      min_soc_fraction: c.minSoc,
      max_soc_fraction: c.maxSoc,
    },
    ev: {
      ...base.ev,
      required_energy_kwh: c.evEnergy,
      max_charge_kw: c.evPower,
      available_from_hour: c.evFrom,
      deadline_hour: c.evDeadline,
    },
    grid: {
      ...base.grid,
      max_import_kw: c.gridLimit,
      availability: Array.from({ length: 24 }, (_, hour) => !outages.has(hour)),
    },
    billing: { ...base.billing, demand_charge_inr_per_kw: c.demandCharge },
    resilience: { ...base.resilience, allow_load_shedding: c.loadShedding, critical_load_fraction: c.criticalShare },
  }
}

/**
 * The exact request body. Unchanged inputs send the base request itself (`{preset}` or `{}`),
 * so the result is shared with the other workspaces; changed scenario inputs send the full
 * scenario; weights and baseline windows are added only when they changed.
 */
export function buildRequest(baseId: StudioBaseId, baseScenario: CampusScenario, base: StudioControls, draft: StudioControls): OptimizationRunRequest {
  const changes = changedControls(base, draft)
  const request: OptimizationRunRequest = changes.some((key) => SCENARIO_KEYS.includes(key))
    ? { scenario: buildScenario(baseScenario, draft, STUDIO_BASES[baseId].label, changes) }
    : { ...STUDIO_BASES[baseId].request }
  if (changes.some((key) => WEIGHT_KEYS.includes(key))) {
    request.weights = {
      energy_cost_weight: draft.energyWeight,
      demand_charge_weight: draft.demandWeight,
      carbon_price_inr_per_kg: draft.carbonPrice,
    }
  }
  if (changes.some((key) => POLICY_KEYS.includes(key))) {
    request.baseline_policy = {
      battery_charge_window: { start_hour: draft.chargeWindowStart, end_hour: draft.chargeWindowEnd },
      battery_discharge_window: { start_hour: draft.dischargeWindowStart, end_hour: draft.dischargeWindowEnd },
    }
  }
  return request
}

// ---------------------------------------------------------------------------------------
// Validation (mirrors the backend's rules; the backend remains the authority)
// ---------------------------------------------------------------------------------------

export type ValidationErrors = Partial<Record<ControlKey, string>>

function withinBound(value: number, field: string, items = false): boolean {
  const entry = API_BOUNDS[field]
  const bound = items ? entry?.items : entry
  if (!bound) return true
  if (bound.minimum !== undefined && value < bound.minimum) return false
  if (bound.exclusiveMinimum !== undefined && value <= bound.exclusiveMinimum) return false
  if (bound.maximum !== undefined && value > bound.maximum) return false
  if (bound.exclusiveMaximum !== undefined && value >= bound.exclusiveMaximum) return false
  return true
}

/**
 * Checks a draft before it is sent: the UI ranges, the backend's cross-field rules
 * (scenario.py and optimization.py validators) and, for scaled profiles, every resulting
 * hourly value against the backend's limits.
 */
export function validateDraft(draft: StudioControls, baseScenario?: CampusScenario): ValidationErrors {
  const errors: ValidationErrors = {}
  for (const spec of CONTROL_SPECS) {
    if (spec.kind !== 'number') continue
    const value = draft[spec.key]
    if (!Number.isFinite(value) || value < spec.min - 1e-9 || value > spec.max + 1e-9) {
      errors[spec.key] = `Enter a value from ${formatControl(spec.key, spec.min)} to ${formatControl(spec.key, spec.max)}.`
    }
  }
  if (draft.minSoc >= draft.maxSoc) errors.maxSoc = 'The maximum charge must be higher than the minimum charge.'
  if (draft.initialSoc < draft.minSoc || draft.initialSoc > draft.maxSoc) {
    errors.initialSoc = `The charge at 00:00 must lie between the minimum (${formatPercent(draft.minSoc * 100, 0)}) and maximum (${formatPercent(draft.maxSoc * 100, 0)}) charge.`
  }
  if (draft.evDeadline <= draft.evFrom) errors.evDeadline = 'Charging must end after it starts.'
  else {
    const deliverable = (draft.evDeadline - draft.evFrom) * draft.evPower
    if (draft.evEnergy > deliverable + 1e-9) {
      errors.evEnergy = `${formatEnergy(draft.evEnergy, 0)} cannot be delivered in the window: ${draft.evDeadline - draft.evFrom} h × ${formatPower(draft.evPower, 0)} = ${formatEnergy(deliverable, 0)}.`
    }
  }
  if (draft.chargeWindowEnd <= draft.chargeWindowStart) errors.chargeWindowEnd = 'The charging window must end after it starts.'
  if (draft.dischargeWindowEnd <= draft.dischargeWindowStart) errors.dischargeWindowEnd = 'The discharging window must end after it starts.'
  if (draft.solarReductionHours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) errors.solarReductionHours = 'Hours must be 00–23.'
  if (draft.outageHours.some((h) => !Number.isInteger(h) || h < 0 || h > 23)) errors.outageHours = 'Hours must be 00–23.'
  if (baseScenario) {
    const scaled: Array<[NumberKey, string, readonly number[]]> = [
      ['solarScale', 'CampusScenario.solar_generation_kw', baseScenario.solar_generation_kw],
      ['demandScale', 'CampusScenario.building_demand_kw', baseScenario.building_demand_kw],
      ['tariffScale', 'CampusScenario.tariff_inr_per_kwh', baseScenario.tariff_inr_per_kwh],
      ['carbonScale', 'CampusScenario.grid_carbon_kg_per_kwh', baseScenario.grid_carbon_kg_per_kwh],
    ]
    for (const [key, field, values] of scaled) {
      if (!errors[key] && values.some((value) => !withinBound(value * draft[key], field, true))) {
        errors[key] = 'At least one hourly value would be outside what the backend accepts.'
      }
    }
  }
  return errors
}

/** Maps a backend field error path (e.g. "scenario.battery.capacity_kwh") to the control that set it. */
export function controlForApiPath(path: string): ControlKey | null {
  const p = path.replace(/^body\./, '')
  const table: Array<[RegExp, ControlKey]> = [
    [/^scenario\.solar_generation_kw/, 'solarScale'],
    [/^scenario\.solar_multiplier/, 'solarReductionFactor'],
    [/^scenario\.building_demand_kw/, 'demandScale'],
    [/^scenario\.tariff_inr_per_kwh/, 'tariffScale'],
    [/^scenario\.grid_carbon_kg_per_kwh/, 'carbonScale'],
    [/^scenario\.battery\.capacity_kwh/, 'batteryCapacity'],
    [/^scenario\.battery\.max_charge_kw/, 'chargePower'],
    [/^scenario\.battery\.max_discharge_kw/, 'dischargePower'],
    [/^scenario\.battery\.initial_soc_fraction/, 'initialSoc'],
    [/^scenario\.battery\.min_soc_fraction/, 'minSoc'],
    [/^scenario\.battery\.max_soc_fraction/, 'maxSoc'],
    [/^scenario\.battery\.charge_efficiency/, 'chargeEfficiency'],
    [/^scenario\.battery\.discharge_efficiency/, 'dischargeEfficiency'],
    [/^scenario\.battery\.wear_cost_inr_per_kwh/, 'wearCost'],
    [/^scenario\.battery$/, 'initialSoc'],
    [/^scenario\.ev\.required_energy_kwh/, 'evEnergy'],
    [/^scenario\.ev\.max_charge_kw/, 'evPower'],
    [/^scenario\.ev\.available_from_hour/, 'evFrom'],
    [/^scenario\.ev\.deadline_hour/, 'evDeadline'],
    [/^scenario\.ev$/, 'evEnergy'],
    [/^scenario\.grid\.max_import_kw/, 'gridLimit'],
    [/^scenario\.grid\.availability/, 'outageHours'],
    [/^scenario\.billing/, 'demandCharge'],
    [/^scenario\.resilience\.critical_load_fraction/, 'criticalShare'],
    [/^weights\.energy_cost_weight/, 'energyWeight'],
    [/^weights\.demand_charge_weight/, 'demandWeight'],
    [/^weights\.carbon_price_inr_per_kg/, 'carbonPrice'],
    [/^baseline_policy\.battery_charge_window/, 'chargeWindowEnd'],
    [/^baseline_policy\.battery_discharge_window/, 'dischargeWindowEnd'],
  ]
  return table.find(([pattern]) => pattern.test(p))?.[1] ?? null
}

// ---------------------------------------------------------------------------------------
// URL form: ?base=<id>&c=<base64url JSON of the changed controls>
// ---------------------------------------------------------------------------------------

export function encodeOverrides(overrides: Overrides): string | null {
  if (Object.keys(overrides).length === 0) return null
  const ordered = Object.fromEntries(
    CONTROL_SPECS.map((spec) => spec.key).filter((key) => key in overrides).map((key) => [key, overrides[key]]),
  )
  return btoa(JSON.stringify(ordered)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Reads changed controls from a shared link. Anything unknown, of the wrong type or outside
 * the control's range is dropped and listed in `rejected`; nothing is ever run from a link.
 */
export function decodeOverrides(text: string | null): { overrides: Overrides; rejected: string[] } {
  if (!text) return { overrides: {}, rejected: [] }
  let parsed: unknown
  try {
    const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
    parsed = JSON.parse(atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4)))
  } catch {
    return { overrides: {}, rejected: ['the changes in this link could not be read'] }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { overrides: {}, rejected: ['the changes in this link could not be read'] }
  }
  const overrides: Record<string, unknown> = {}
  const rejected: string[] = []
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const spec = SPEC_BY_KEY[key as ControlKey]
    if (!spec) {
      rejected.push(key)
      continue
    }
    const valid =
      spec.kind === 'number'
        ? typeof value === 'number' && Number.isFinite(value) && value >= spec.min - 1e-9 && value <= spec.max + 1e-9
        : spec.kind === 'bool'
          ? typeof value === 'boolean'
          : Array.isArray(value) &&
            value.length <= 24 &&
            value.every((hour) => Number.isInteger(hour) && hour >= 0 && hour <= 23) &&
            new Set(value).size === value.length
    if (valid) overrides[key] = spec.kind === 'hours' ? [...(value as number[])].sort((a, b) => a - b) : value
    else rejected.push(spec.label)
  }
  return { overrides: overrides as Overrides, rejected }
}

// ---------------------------------------------------------------------------------------
// Input summary: sums of the inputs, not predictions
// ---------------------------------------------------------------------------------------

export interface InputFact {
  label: string
  value: string
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

export function inputSummary(scenario: CampusScenario): InputFact[] {
  const solar = scenario.solar_generation_kw.map((value, hour) => value * scenario.solar_multiplier[hour])
  const b = scenario.battery
  const outages = scenario.grid.availability.filter((up) => !up).length
  const tariffs = scenario.tariff_inr_per_kwh
  return [
    { label: 'Buildings need over the day', value: formatEnergy(sum(scenario.building_demand_kw), 0) },
    { label: 'Buildings’ busiest hour', value: formatPower(Math.max(...scenario.building_demand_kw), 0) },
    { label: 'Essential use over the day', value: formatEnergy(sum(scenario.building_demand_kw) * scenario.resilience.critical_load_fraction, 0) },
    { label: 'Solar over the day', value: formatEnergy(sum(solar), 0) },
    { label: 'Usable battery energy', value: formatEnergy(b.capacity_kwh * (b.max_soc_fraction - b.min_soc_fraction), 0) },
    { label: 'Charge the cars need', value: `${formatEnergy(scenario.ev.required_energy_kwh, 0)}, ${formatHour(scenario.ev.available_from_hour)}–${formatHour(scenario.ev.deadline_hour)}` },
    { label: 'Most the grid can supply', value: formatPower(scenario.grid.max_import_kw, 0) },
    { label: 'Blackout', value: outages === 0 ? 'None' : `${outages} h` },
    { label: 'Price range', value: `${formatInr(Math.min(...tariffs), 2)}–${formatInr(Math.max(...tariffs), 2)}/kWh` },
  ]
}

// ---------------------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------------------

export interface DetailRow {
  label: string
  baseline: string
  optimized: string
  comparison: Pick<MetricComparison, 'baseline' | 'absolute_change' | 'verdict'> | null
  formatAbsolute?: (value: number) => string
  note?: string
}

/** Further baseline-against-optimized metrics, with the backend's comparisons where it gives one. */
export function detailRows(run: OptimizationRunResponse): DetailRow[] {
  const b = run.baseline_metrics
  const o = run.optimized_metrics
  const i = run.improvement
  const kwh = (v: number) => formatEnergy(v, 0)
  const inr = (v: number) => formatInr(v)
  const rows: DetailRow[] = [
    { label: 'From the grid', baseline: kwh(b.total_grid_import_kwh), optimized: kwh(o.total_grid_import_kwh), comparison: i.grid_import_kwh, formatAbsolute: kwh },
    { label: 'Solar used', baseline: kwh(b.solar_utilized_kwh), optimized: kwh(o.solar_utilized_kwh), comparison: i.solar_utilized_kwh, formatAbsolute: kwh },
    { label: 'Solar wasted', baseline: kwh(b.solar_curtailed_kwh), optimized: kwh(o.solar_curtailed_kwh), comparison: null },
    { label: 'Energy part of the bill', baseline: inr(b.energy_cost_inr), optimized: inr(o.energy_cost_inr), comparison: i.energy_cost_inr, formatAbsolute: inr },
    { label: 'Peak charge', baseline: inr(b.demand_charge_inr), optimized: inr(o.demand_charge_inr), comparison: i.demand_charge_inr, formatAbsolute: inr },
    { label: 'Battery wear', baseline: inr(b.battery_wear_cost_inr), optimized: inr(o.battery_wear_cost_inr), comparison: i.battery_wear_cost_inr, formatAbsolute: inr },
    { label: 'Total running cost', baseline: inr(b.total_operating_cost_inr), optimized: inr(o.total_operating_cost_inr), comparison: i.total_operating_cost_inr, formatAbsolute: inr, note: 'Bill plus battery wear' },
    { label: 'Charge given to cars', baseline: kwh(b.ev_energy_delivered_kwh), optimized: kwh(o.ev_energy_delivered_kwh), comparison: i.ev_unserved_energy_kwh.absolute_change === 0 ? null : { ...i.ev_unserved_energy_kwh, absolute_change: o.ev_energy_delivered_kwh - b.ev_energy_delivered_kwh, baseline: b.ev_energy_delivered_kwh }, formatAbsolute: kwh, note: `Needed ${formatEnergy(run.scenario.ev.required_energy_kwh, 0)}` },
  ]
  return rows
}

export interface ImpactRow {
  label: string
  base: string
  custom: string
  change: Change
  /** Formats a value of this metric. */
  format: (value: number) => string
  /** How the change is shown: relative percent, or in its own unit (percentage points for a share). */
  display: 'percent' | 'absolute'
  /** Formats the size of the change when display is "absolute". */
  formatChange: (value: number) => string
}

/**
 * The custom scenario's optimized result against the base scenario's optimized result: two
 * genuine backend runs. Direction says which way is better; null values give no verdict.
 */
export function impactRows(custom: OptimizationRunResponse, base: OptimizationRunResponse): ImpactRow[] {
  const c = custom.optimized_metrics
  const b = base.optimized_metrics
  const share = (v: number | null) => (v === null ? null : v * 100)
  const rows: Array<[string, number | null, number | null, 'lower' | 'higher' | 'neutral', (v: number) => string]> = [
    ['Electricity bill', b.total_billed_cost_inr, c.total_billed_cost_inr, 'lower', (v) => formatInr(v)],
    ['Peak grid use', b.peak_grid_demand_kw, c.peak_grid_demand_kw, 'lower', (v) => formatPower(v)],
    ['Carbon emissions', b.carbon_emissions_kg, c.carbon_emissions_kg, 'lower', (v) => `${formatNumber(v, 0)} kg`],
    ['Powered by solar', share(b.solar_share_of_consumption), share(c.solar_share_of_consumption), 'higher', (v) => formatPercent(v)],
    ['From the grid', b.total_grid_import_kwh, c.total_grid_import_kwh, 'lower', (v) => formatEnergy(v, 0)],
    ['Total running cost', b.total_operating_cost_inr, c.total_operating_cost_inr, 'lower', (v) => formatInr(v)],
    ['Battery use', b.battery_equivalent_full_cycles, c.battery_equivalent_full_cycles, 'neutral', (v) => formatNumber(v, 2)],
    ['Essential power lost', base.resilience.optimized.unserved_critical_energy_kwh, custom.resilience.optimized.unserved_critical_energy_kwh, 'lower', (v) => formatEnergy(v)],
    ['Charge given to cars', b.ev_energy_delivered_kwh, c.ev_energy_delivered_kwh, 'higher', (v) => formatEnergy(v, 0)],
  ]
  return rows.map(([label, baseValue, customValue, direction, format]) => {
    const share = label === 'Powered by solar'
    return {
      label,
      base: baseValue === null ? '—' : format(baseValue),
      custom: customValue === null ? '—' : format(customValue),
      change: compareValues(baseValue, customValue, direction, 1e-6),
      format,
      // A change between two percentages is in percentage points, not percent.
      display: share ? 'absolute' : 'percent',
      formatChange: share ? (v: number) => `${formatNumber(v, 1)} pts` : format,
    }
  })
}

// ---------------------------------------------------------------------------------------
// Schedule-based explanation: fixed rules over real values, not an AI model
// ---------------------------------------------------------------------------------------

const FLOW = 0.05

function weightedAverage(weights: readonly number[], values: readonly number[]): number | null {
  const total = sum(weights)
  return total > FLOW ? sum(weights.map((weight, hour) => weight * values[hour])) / total : null
}

const activeHours = (values: readonly number[]) => values.flatMap((value, hour) => (value > FLOW ? [hour] : []))

/**
 * Plain sentences about what the optimized schedule did, each only when the response's values
 * support it. They describe the schedule and the objective; they do not claim other causes.
 */
export function explainSchedule(run: OptimizationRunResponse): string[] {
  const out: string[] = []
  const o = run.optimized_schedule
  const b = run.baseline_schedule
  const tariff = run.scenario.tariff_inr_per_kwh
  const i = run.improvement

  const peak = i.peak_grid_demand_kw
  if (isNegligibleChange(peak)) {
    out.push(`Peak grid use is the same with and without GridWise: ${formatPower(run.optimized_metrics.peak_grid_demand_kw)}.`)
  } else {
    out.push(
      `Peak grid use ${peak.absolute_change < 0 ? 'fell' : 'rose'} from ${formatPower(peak.baseline)} without GridWise to ${formatPower(peak.optimized)} with it.`,
    )
  }

  const charged = sum(o.battery_charge_kw)
  const discharged = sum(o.battery_discharge_kw)
  if (charged > FLOW && discharged > FLOW) {
    const buy = weightedAverage(o.battery_charge_kw, tariff)
    const use = weightedAverage(o.battery_discharge_kw, tariff)
    const cheaper = buy !== null && use !== null && buy < use - 0.005
    out.push(
      `The battery filled up with ${formatEnergy(charged, 0)} during ${formatHourSpans(activeHours(o.battery_charge_kw))}` +
        (buy !== null ? `, when power cost ${formatInr(buy, 2)}/kWh on average,` : '') +
        ` and gave back ${formatEnergy(discharged, 0)} during ${formatHourSpans(activeHours(o.battery_discharge_kw))}` +
        (use !== null ? `, when it cost ${formatInr(use, 2)}/kWh` : '') +
        (cheaper ? ': it bought cheap and used it when power was dear.' : '.'),
    )
  } else if (charged <= FLOW && discharged <= FLOW) {
    out.push('The GridWise plan does not use the battery.')
  }

  const evO = weightedAverage(o.ev_charge_kw, tariff)
  const evB = weightedAverage(b.ev_charge_kw, tariff)
  if (evO !== null && evB !== null && Math.abs(evO - evB) > 0.005) {
    out.push(
      `With GridWise the cars charge ${formatHourSpans(activeHours(o.ev_charge_kw))} at ${formatInr(evO, 2)}/kWh on average; without it they charge as soon as they plug in (${formatHourSpans(activeHours(b.ev_charge_kw))}) at ${formatInr(evB, 2)}/kWh.`,
    )
  }

  const curtailed = run.optimized_metrics.solar_curtailed_kwh
  if (curtailed > FLOW) out.push(`${formatEnergy(curtailed)} of solar went unused in the GridWise plan.`)

  const carbonPrice = run.weights.carbon_price_inr_per_kg
  if (carbonPrice > 0) {
    out.push(
      `GridWise counts carbon at ${formatInr(carbonPrice, 0)}/kg (never billed). Emissions are ${formatNumber(run.baseline_metrics.carbon_emissions_kg, 0)} kg without GridWise and ${formatNumber(run.optimized_metrics.carbon_emissions_kg, 0)} kg with it.`,
    )
  }

  const r = run.resilience.optimized
  if (r.unserved_critical_energy_kwh > FLOW) out.push(`Essential buildings lose ${formatEnergy(r.unserved_critical_energy_kwh)}: the smallest loss GridWise could find.`)
  if (r.unserved_flexible_energy_kwh > FLOW) out.push(`${formatEnergy(r.unserved_flexible_energy_kwh)} of less urgent use is paused (paused, not moved to other hours).`)
  if (r.ev_unserved_energy_kwh > FLOW) out.push(`The cars miss ${formatEnergy(r.ev_unserved_energy_kwh)} of the charge they need.`)

  if (!run.baseline_feasible) {
    out.push(
      `Without GridWise, the campus breaks ${run.baseline_violations.length} limit${run.baseline_violations.length === 1 ? '' : 's'}, so the comparisons above are not real savings.`,
    )
  }
  return out
}

/** The first outage hour of a scenario, or midday: where the Studio's hour view opens. */
export function defaultHour(scenario: CampusScenario | undefined): number {
  const first = scenario?.grid.availability.findIndex((up) => !up) ?? -1
  return first >= 0 ? first : 12
}
