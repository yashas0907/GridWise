/**
 * What each node card in the twin says, as plain data. Values come from `twinHour`; this
 * module only chooses wording and formats numbers (an em dash when a value is unavailable).
 */
import { ENERGY_COLORS } from '../../domain/energy'
import { EMPTY, formatHour, formatNumber, formatPercent, formatPower } from '../../domain/format'
import { FLOW_EPSILON_KW, type TwinHour, type TwinNodeId } from '../../domain/twin'

export const NODE_TITLES: Record<TwinNodeId, string> = {
  grid: 'Grid',
  solar: 'Solar',
  battery: 'Battery',
  bus: 'Power hub',
  critical: 'Essential buildings',
  flexible: 'Flexible buildings',
  ev: 'EV chargers',
}

/** A URL value that names a twin node. */
export function isTwinNode(value: string | null): value is TwinNodeId {
  return value !== null && Object.hasOwn(NODE_TITLES, value)
}

export type CardTone = 'default' | 'muted' | 'danger' | 'warning'

export interface CardLine {
  text: string
  tone?: CardTone
}

export interface CardBarSegment {
  fraction: number
  color: string
}

export interface CardModel {
  title: string
  value: string
  lines: CardLine[]
  /** A small proportional bar: served vs unserved, SOC, EV progress. */
  bar?: CardBarSegment[]
  /** Positions of tick marks on the bar (0-1), e.g. the battery's SOC limits. */
  ticks?: number[]
  badge?: { text: string; tone: 'danger' | 'warning' }
  /** Desaturated: the grid during an outage. */
  dimmed?: boolean
  /** Short spoken summary for the node's accessible name. */
  summary: string
}

export const NODE_COLORS: Record<Exclude<TwinNodeId, 'bus'>, string> = {
  grid: ENERGY_COLORS.grid,
  solar: ENERGY_COLORS.solar,
  battery: ENERGY_COLORS.battery,
  critical: ENERGY_COLORS.critical,
  flexible: ENERGY_COLORS.flexible,
  ev: ENERGY_COLORS.ev,
}

const positive = (value: number | null): value is number => value !== null && value > FLOW_EPSILON_KW
const fraction = (part: number | null, whole: number | null) =>
  part !== null && whole !== null && whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0

/** Battery state of charge as a share of capacity: 496 of 800 kWh -> 62%. */
export function socPercent(t: TwinHour): number | null {
  return t.battery.socEndKwh === null || t.battery.capacityKwh <= 0
    ? null
    : (100 * t.battery.socEndKwh) / t.battery.capacityKwh
}

function loadCard(t: TwinHour, kind: 'critical' | 'flexible', compact: boolean): CardModel {
  const load = t[kind]
  const unservedColor = kind === 'critical' ? ENERGY_COLORS.unservedCritical : ENERGY_COLORS.unservedFlexible
  const title = kind === 'critical' ? (compact ? 'Essential' : 'Essential buildings') : compact ? 'Flexible' : 'Flexible buildings'
  const short = positive(load.unservedKw)
  return {
    title,
    value: formatPower(load.servedKw),
    lines: [
      { text: compact ? `of ${formatNumber(load.demandKw)} kW` : `powered, of ${formatPower(load.demandKw)} needed`, tone: 'muted' },
      short
        ? { text: `${compact ? '' : 'Without power: '}${formatPower(load.unservedKw)}${compact ? ' short' : ''}`, tone: kind === 'critical' ? 'danger' : 'warning' }
        : { text: load.servedKw === null ? 'Unavailable' : 'Fully powered', tone: 'muted' },
    ],
    bar: [
      { fraction: fraction(load.servedKw, load.demandKw), color: NODE_COLORS[kind] },
      { fraction: fraction(load.unservedKw, load.demandKw), color: unservedColor },
    ],
    summary: `${NODE_TITLES[kind]}: ${formatPower(load.servedKw)} powered of ${formatPower(load.demandKw)} needed${short ? `, ${formatPower(load.unservedKw)} without power` : ''}`,
  }
}

export function cardModel(id: Exclude<TwinNodeId, 'bus'>, t: TwinHour, compact: boolean): CardModel {
  switch (id) {
    case 'grid': {
      const importing = positive(t.grid.importKw)
      return {
        title: 'Grid',
        value: formatPower(t.grid.importKw),
        lines: t.gridAvailable
          ? [
              { text: importing ? 'Supplying' : 'Not supplying', tone: 'muted' },
              ...(compact ? [] : [{ text: `Limit ${formatPower(t.grid.limitKw, 0)}`, tone: 'muted' as const }]),
            ]
          : [{ text: 'Disconnected', tone: 'danger' }],
        badge: t.gridAvailable ? undefined : { text: 'Blackout', tone: 'danger' },
        dimmed: !t.gridAvailable,
        summary: t.gridAvailable ? `Grid: supplying ${formatPower(t.grid.importKw)}` : 'Grid: blackout, disconnected',
      }
    }
    case 'solar': {
      const reduced = t.solar.multiplier < 1 - 1e-9
      const curtailed = positive(t.solar.curtailedKw)
      return {
        title: 'Solar',
        value: formatPower(t.solar.usedKw),
        lines: [
          { text: compact ? `of ${formatNumber(t.solar.availableKw)} kW` : `used of ${formatPower(t.solar.availableKw)} available`, tone: 'muted' },
          curtailed
            ? { text: `${formatPower(t.solar.curtailedKw)} unused`, tone: 'warning' }
            : { text: positive(t.solar.availableKw) ? 'Nothing wasted' : 'No sunlight', tone: 'muted' },
        ],
        bar: [{ fraction: fraction(t.solar.usedKw, t.solar.availableKw), color: NODE_COLORS.solar }],
        badge: reduced ? { text: compact ? 'Cloudy' : `${formatPercent(t.solar.multiplier * 100, 0)} of normal sun`, tone: 'warning' } : undefined,
        summary: `Solar: ${formatPower(t.solar.usedKw)} used of ${formatPower(t.solar.availableKw)} available`,
      }
    }
    case 'battery': {
      const b = t.battery
      const soc = socPercent(t)
      const power = b.mode === 'charging' ? b.chargeKw : b.mode === 'discharging' ? b.dischargeKw : null
      const modeText = { charging: 'Filling', discharging: 'Giving power', idle: 'Resting', unavailable: 'Unavailable' }[b.mode]
      const lines: CardLine[] = compact
        ? [
            { text: `${formatNumber(b.socEndKwh, 0)} kWh`, tone: 'muted' },
            { text: modeText, tone: b.mode === 'idle' ? 'muted' : 'default' },
            ...(power !== null ? [{ text: formatPower(power), tone: 'default' as const }] : []),
          ]
        : [
            { text: `${formatNumber(b.socEndKwh)} of ${formatNumber(b.capacityKwh, 0)} kWh stored`, tone: 'muted' },
            { text: power !== null ? `${modeText} ${formatPower(power)}` : modeText, tone: b.mode === 'idle' ? 'muted' : 'default' },
          ]
      return {
        title: 'Battery',
        value: soc === null ? EMPTY : formatPercent(soc, 0),
        lines,
        bar: [{ fraction: soc === null ? 0 : soc / 100, color: NODE_COLORS.battery }],
        ticks: b.capacityKwh > 0 ? [b.minSocKwh / b.capacityKwh, b.maxSocKwh / b.capacityKwh] : [],
        summary: `Battery: ${formatPercent(soc, 0)} full, ${power !== null ? `${modeText.toLowerCase()} ${formatPower(power)}` : modeText.toLowerCase()}`,
      }
    }
    case 'critical':
    case 'flexible':
      return loadCard(t, id, compact)
    case 'ev': {
      const e = t.ev
      return {
        title: compact ? 'EV chargers' : 'EV chargers',
        value: formatPower(e.chargeKw),
        lines: [
          e.pluggedIn
            ? { text: compact ? 'Plugged in' : `Plugged in ${formatHour(e.windowStart)}–${formatHour(e.windowEnd)}`, tone: 'muted' }
            : { text: compact ? 'Not plugged in' : `Plugged in ${formatHour(e.windowStart)}–${formatHour(e.windowEnd)} only`, tone: 'muted' },
          { text: `${formatNumber(e.deliveredKwh, 0)} of ${formatNumber(e.requiredKwh, 0)} kWh`, tone: 'muted' },
        ],
        bar: [{ fraction: fraction(e.deliveredKwh, e.requiredKwh), color: NODE_COLORS.ev }],
        summary: `EV chargers: charging ${formatPower(e.chargeKw)}, ${formatNumber(e.deliveredKwh, 0)} of ${formatNumber(e.requiredKwh, 0)} kWh delivered so far`,
      }
    }
  }
}
