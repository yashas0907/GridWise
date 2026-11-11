/**
 * Pure transforms for the Digital Twin: one hour of one schedule, turned into the values each
 * node shows and the flows between the nodes and the campus bus.
 *
 * Nothing here is invented. Every power value is read from the backend's hourly arrays; the
 * few derived values are stated where they are computed (demand = served + unserved, solar
 * available = forecast x multiplier, EV delivered = running sum of EV charging). A value the
 * response does not contain comes back as null and is shown as unavailable.
 *
 * The campus bus is a balance point, not a wiring diagram. The backend's energy balance is
 *   grid + solar used + battery discharge = critical served + flexible served + EV + battery charge
 * so the twin draws each term as a flow into or out of the bus. It does not claim which
 * source supplies which load, because the optimizer does not decide that.
 */
import type { OptimizationRunResponse } from '../api/types'
import { ENERGY_COLORS } from './energy'
import type { ScheduleView } from './resilience'

/** Below this a power value rounds to 0.0 kW on screen, so it is drawn as no flow. */
export const FLOW_EPSILON_KW = 0.05

export type TwinNodeId = 'grid' | 'solar' | 'battery' | 'bus' | 'critical' | 'flexible' | 'ev'
export type FlowId = Exclude<TwinNodeId, 'bus'>

/** Which way energy moves along a link: into the bus, out of it, or not at all. */
export type FlowDirection = 'toBus' | 'fromBus' | 'none'

/**
 * - active: energy is flowing.
 * - idle: the link exists but carries no energy this hour.
 * - disconnected: the grid is down (a scenario input), so the link is cut.
 * - unavailable: the response does not contain this value.
 */
export type FlowState = 'active' | 'idle' | 'disconnected' | 'unavailable'

export interface Flow {
  id: FlowId
  label: string
  kw: number | null
  direction: FlowDirection
  state: FlowState
  color: string
}

export type BatteryMode = 'charging' | 'discharging' | 'idle' | 'unavailable'

export interface TwinHour {
  hour: number
  view: ScheduleView
  gridAvailable: boolean
  grid: {
    importKw: number | null
    limitKw: number
    tariffInrPerKwh: number | null
    carbonKgPerKwh: number | null
  }
  solar: {
    forecastKw: number | null
    multiplier: number
    /** forecast x multiplier: what the panels could produce this hour. */
    availableKw: number | null
    usedKw: number | null
    curtailedKw: number | null
  }
  battery: {
    mode: BatteryMode
    chargeKw: number | null
    dischargeKw: number | null
    /** Stored energy at the start of the hour (the previous hour's end, or the initial SOC). */
    socStartKwh: number | null
    /** Stored energy at the end of the hour, as the backend reports it. */
    socEndKwh: number | null
    capacityKwh: number
    minSocKwh: number
    maxSocKwh: number
    maxChargeKw: number
    maxDischargeKw: number
    chargeEfficiency: number
    dischargeEfficiency: number
  }
  critical: LoadService
  flexible: LoadService
  ev: {
    chargeKw: number | null
    maxChargeKw: number
    windowStart: number
    /** Exclusive: charging must be finished before this hour starts. */
    windowEnd: number
    pluggedIn: boolean
    /** Energy delivered from the start of the day to the end of this hour. */
    deliveredKwh: number | null
    requiredKwh: number
    /** Whole-day shortfall reported by the backend for this schedule. */
    dayShortfallKwh: number | null
  }
  bus: {
    supplyKw: number | null
    useKw: number | null
    /** supply - use; the backend's validator holds this at zero within its tolerance. */
    residualKw: number | null
  }
  /** Building demand (critical + flexible) plus EV charging this hour. */
  totalDemandKw: number | null
  flows: Flow[]
}

export interface LoadService {
  /** served + unserved, i.e. the backend's demand split for this hour. */
  demandKw: number | null
  servedKw: number | null
  unservedKw: number | null
  /** Share of demand served, 0-100. null when there is no demand or no data. */
  servedPercent: number | null
}

/** A finite number from an hourly array, or null when the response does not contain one. */
function at(values: readonly number[] | undefined | null, hour: number): number | null {
  const value = values?.[hour]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function sum(values: Array<number | null>): number | null {
  return values.some((value) => value === null) ? null : (values as number[]).reduce((a, b) => a + b, 0)
}

function scheduleOf(run: OptimizationRunResponse, view: ScheduleView) {
  return view === 'optimized' ? run.optimized_schedule : run.baseline_schedule
}

function loadService(served: number | null, unserved: number | null): LoadService {
  const demand = sum([served, unserved])
  return {
    demandKw: demand,
    servedKw: served,
    unservedKw: unserved,
    servedPercent: demand !== null && served !== null && demand > FLOW_EPSILON_KW ? (100 * served) / demand : null,
  }
}

function flowFor(id: FlowId, label: string, kw: number | null, outward: boolean): Flow {
  const state: FlowState = kw === null ? 'unavailable' : kw > FLOW_EPSILON_KW ? 'active' : 'idle'
  return {
    id,
    label,
    kw,
    direction: state === 'active' ? (outward ? 'fromBus' : 'toBus') : 'none',
    state,
    color: ENERGY_COLORS[id],
  }
}

export function batteryMode(chargeKw: number | null, dischargeKw: number | null): BatteryMode {
  if (chargeKw === null || dischargeKw === null) return 'unavailable'
  if (dischargeKw > FLOW_EPSILON_KW) return 'discharging'
  if (chargeKw > FLOW_EPSILON_KW) return 'charging'
  return 'idle'
}

export function twinHour(run: OptimizationRunResponse, view: ScheduleView, hour: number): TwinHour {
  const s = scheduleOf(run, view)
  const scenario = run.scenario
  const gridAvailable = scenario.grid.availability[hour] ?? true

  const gridKw = at(s.grid_import_kw, hour)
  const solarUsed = at(s.solar_used_kw, hour)
  const charge = at(s.battery_charge_kw, hour)
  const discharge = at(s.battery_discharge_kw, hour)
  const critical = loadService(at(s.critical_served_kw, hour), at(s.critical_unserved_kw, hour))
  const flexible = loadService(at(s.flexible_served_kw, hour), at(s.flexible_unserved_kw, hour))
  const evKw = at(s.ev_charge_kw, hour)

  const forecast = at(scenario.solar_generation_kw, hour)
  const multiplier = at(scenario.solar_multiplier, hour) ?? 1
  const metrics = view === 'optimized' ? run.optimized_metrics : run.baseline_metrics
  const socStart = hour === 0 ? (metrics?.battery_initial_soc_kwh ?? null) : at(s.battery_soc_kwh, hour - 1)
  const mode = batteryMode(charge, discharge)
  const battery = scenario.battery

  const supply = sum([gridKw, solarUsed, discharge])
  const use = sum([critical.servedKw, flexible.servedKw, evKw, charge])

  const gridFlow = flowFor('grid', 'Grid import', gridKw, false)
  const batteryFlow: Flow =
    mode === 'charging'
      ? flowFor('battery', 'Battery charging', charge, true)
      : mode === 'discharging'
        ? flowFor('battery', 'Battery discharging', discharge, false)
        : flowFor('battery', 'Battery', mode === 'unavailable' ? null : 0, false)

  return {
    hour,
    view,
    gridAvailable,
    grid: {
      importKw: gridKw,
      limitKw: scenario.grid.max_import_kw,
      tariffInrPerKwh: at(scenario.tariff_inr_per_kwh, hour),
      carbonKgPerKwh: at(scenario.grid_carbon_kg_per_kwh, hour),
    },
    solar: {
      forecastKw: forecast,
      multiplier,
      availableKw: forecast === null ? null : forecast * multiplier,
      usedKw: solarUsed,
      curtailedKw: at(s.solar_curtailed_kw, hour),
    },
    battery: {
      mode,
      chargeKw: charge,
      dischargeKw: discharge,
      socStartKwh: socStart,
      socEndKwh: at(s.battery_soc_kwh, hour),
      capacityKwh: battery.capacity_kwh,
      minSocKwh: battery.capacity_kwh * battery.min_soc_fraction,
      maxSocKwh: battery.capacity_kwh * battery.max_soc_fraction,
      maxChargeKw: battery.max_charge_kw,
      maxDischargeKw: battery.max_discharge_kw,
      chargeEfficiency: battery.charge_efficiency,
      dischargeEfficiency: battery.discharge_efficiency,
    },
    critical,
    flexible,
    ev: {
      chargeKw: evKw,
      maxChargeKw: scenario.ev.max_charge_kw,
      windowStart: scenario.ev.available_from_hour,
      windowEnd: scenario.ev.deadline_hour,
      pluggedIn: hour >= scenario.ev.available_from_hour && hour < scenario.ev.deadline_hour,
      deliveredKwh: sum(Array.from({ length: hour + 1 }, (_, h) => at(s.ev_charge_kw, h))),
      requiredKwh: scenario.ev.required_energy_kwh,
      dayShortfallKwh: typeof s.ev_unserved_kwh === 'number' ? s.ev_unserved_kwh : null,
    },
    bus: {
      supplyKw: supply,
      useKw: use,
      residualKw: supply !== null && use !== null ? supply - use : null,
    },
    totalDemandKw: sum([critical.demandKw, flexible.demandKw, evKw]),
    flows: [
      // A grid that is down is cut, whatever the import value (the backend forces it to 0).
      gridAvailable ? gridFlow : { ...gridFlow, direction: 'none', state: 'disconnected' },
      flowFor('solar', 'Solar used', solarUsed, false),
      batteryFlow,
      flowFor('critical', 'Critical load served', critical.servedKw, true),
      flowFor('flexible', 'Flexible load served', flexible.servedKw, true),
      flowFor('ev', 'EV charging', evKw, true),
    ],
  }
}

/**
 * The largest single flow in the run, across every link, every hour and BOTH schedules.
 * Line widths are scaled against it, so a width means the same power in every hour and in
 * either view.
 */
export function maxFlowKw(run: OptimizationRunResponse): number {
  let max = 0
  for (const s of [run.optimized_schedule, run.baseline_schedule]) {
    for (const series of [
      s.grid_import_kw,
      s.solar_used_kw,
      s.battery_charge_kw,
      s.battery_discharge_kw,
      s.critical_served_kw,
      s.flexible_served_kw,
      s.ev_charge_kw,
    ]) {
      for (const value of series ?? []) if (Number.isFinite(value) && value > max) max = value
    }
  }
  return max
}

/** Line width proportional to power, above a minimum that keeps small flows visible. */
export function flowWidth(kw: number | null, maxKw: number, range: { min: number; max: number }): number {
  if (kw === null || kw <= FLOW_EPSILON_KW || maxKw <= 0) return range.min
  return range.min + (range.max - range.min) * Math.min(1, kw / maxKw)
}

/** Per-hour markers for the day timeline: outage, and any unserved load in this schedule. */
export interface DayMarker {
  hour: number
  outage: boolean
  criticalUnservedKw: number | null
  flexibleUnservedKw: number | null
  batteryMode: BatteryMode
}

export function dayMarkers(run: OptimizationRunResponse, view: ScheduleView): DayMarker[] {
  const s = scheduleOf(run, view)
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    outage: run.scenario.grid.availability[hour] === false,
    criticalUnservedKw: at(s.critical_unserved_kw, hour),
    flexibleUnservedKw: at(s.flexible_unserved_kw, hour),
    batteryMode: batteryMode(at(s.battery_charge_kw, hour), at(s.battery_discharge_kw, hour)),
  }))
}
