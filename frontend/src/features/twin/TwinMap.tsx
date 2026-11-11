import type { KeyboardEvent } from 'react'
import { formatHourRange, formatPower } from '../../domain/format'
import { flowWidth, type Flow, type TwinHour, type TwinNodeId } from '../../domain/twin'
import { cardModel, NODE_COLORS, type CardModel, type CardTone } from './cards'
import type { Box, Edge, TwinLayout } from './layout'

const INK = '#070b14'
const SURFACE = '#0e1626'
const SURFACE_SELECTED = '#13203a'
const LINE = 'rgba(148,163,184,0.22)'
const IDLE = 'rgba(148,163,184,0.38)'
const DANGER = '#f87171'
const TONE: Record<CardTone, string> = {
  default: '#e6edf7',
  muted: '#9aa8bf',
  danger: '#f87171',
  warning: '#fb923c',
}

type NodeId = Exclude<TwinNodeId, 'bus'>
const NODE_ORDER: NodeId[] = ['grid', 'solar', 'battery', 'critical', 'flexible', 'ev']

interface TwinMapProps {
  data: TwinHour
  layout: TwinLayout
  /** Largest flow in the run (both schedules), so widths compare across hours and views. */
  maxKw: number
  animate: boolean
  /** The highlighted node, or null for none. */
  selected: TwinNodeId | null
  onSelect: (id: TwinNodeId) => void
}

function activate(event: KeyboardEvent, select: () => void) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    select()
  }
}

/** The direction arrow drawn on every active flow, so direction reads without motion. */
function Arrow({ x, y, angle, size, color }: { x: number; y: number; angle: number; size: number; color: string }) {
  return (
    <polygon
      points={`${-size},${-size * 0.85} ${size},0 ${-size},${size * 0.85}`}
      transform={`translate(${x} ${y}) rotate(${angle})`}
      fill={color}
      stroke={INK}
      strokeWidth={1.5}
      strokeLinejoin="round"
    />
  )
}

function FlowLine({ flow, edge, width, animate, layout }: { flow: Flow; edge: Edge; width: number; animate: boolean; layout: TwinLayout }) {
  // Lines run in the direction the energy moves, so the dash animation and arrow follow it.
  const [from, to] = flow.direction === 'fromBus' ? [edge.bus, edge.node] : [edge.node, edge.bus]
  const [x1, y1] = from
  const [x2, y2] = to
  const mx = (x1 + x2) / 2
  const my = (y1 + y2) / 2
  const angle = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI
  const title =
    flow.state === 'disconnected'
      ? 'Grid disconnected: outage this hour'
      : flow.state === 'unavailable'
        ? `${flow.label}: not reported`
        : flow.state === 'idle'
          ? `${flow.label}: no flow this hour`
          : `${flow.label}: ${formatPower(flow.kw)}`
  const common = {
    'data-flow': flow.id,
    'data-state': flow.state,
    'data-direction': flow.direction,
    'data-width': width.toFixed(2),
    'data-animated': String(flow.state === 'active' && animate),
  }

  if (flow.state === 'active') {
    const dash = layout.compact ? '8 16' : '12 12'
    return (
      <g {...common}>
        <title>{title}</title>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={flow.color} strokeOpacity={0.22} strokeWidth={width} strokeLinecap="round" />
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={flow.color}
          strokeWidth={width}
          strokeDasharray={dash}
          className={animate ? 'twin-flow-animated' : undefined}
        />
        <Arrow x={mx} y={my} angle={angle} size={Math.max(layout.compact ? 5 : 7, width * 0.55)} color={flow.color} />
      </g>
    )
  }

  if (flow.state === 'disconnected') {
    // A cut link: two dashed stubs, a gap, and a cross in the gap.
    const gap = layout.compact ? 10 : 16
    const len = Math.hypot(x2 - x1, y2 - y1)
    const ux = (x2 - x1) / len
    const uy = (y2 - y1) / len
    const c = layout.compact ? 5 : 7
    return (
      <g {...common}>
        <title>{title}</title>
        <line x1={x1} y1={y1} x2={mx - ux * gap} y2={my - uy * gap} stroke={DANGER} strokeOpacity={0.7} strokeWidth={2} strokeDasharray="4 5" />
        <line x1={mx + ux * gap} y1={my + uy * gap} x2={x2} y2={y2} stroke={DANGER} strokeOpacity={0.7} strokeWidth={2} strokeDasharray="4 5" />
        <path d={`M${mx - c},${my - c} L${mx + c},${my + c} M${mx + c},${my - c} L${mx - c},${my + c}`} stroke={DANGER} strokeWidth={2.5} strokeLinecap="round" />
      </g>
    )
  }

  return (
    <g {...common}>
      <title>{title}</title>
      <line
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={IDLE}
        strokeWidth={1.5}
        strokeDasharray={flow.state === 'unavailable' ? '1 6' : '3 6'}
        strokeLinecap="round"
      />
    </g>
  )
}

function NodeCard({
  id,
  box,
  card,
  layout,
  selected,
  onSelect,
}: {
  id: NodeId
  box: Box
  card: CardModel
  layout: TwinLayout
  selected: boolean
  onSelect: (id: TwinNodeId) => void
}) {
  const x = box.cx - box.w / 2
  const y = box.cy - box.h / 2
  const pad = layout.compact ? 8 : 16
  const { font } = layout
  const color = NODE_COLORS[id]
  const accent = card.dimmed ? '#64748b' : color
  const lineY = layout.compact ? [55, 68, 81] : [80, 98]
  const barY = y + box.h - (layout.compact ? 12 : 14)
  const barW = box.w - pad * 2
  // Each bar segment starts where the previous one ends.
  const starts = (card.bar ?? []).map((_, index, all) => all.slice(0, index).reduce((sum, s) => sum + s.fraction * barW, 0))

  return (
    <g
      className="twin-node"
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${card.summary}. Show details`}
      data-node={id}
      data-dimmed={card.dimmed ? 'true' : undefined}
      onClick={() => onSelect(id)}
      onKeyDown={(event) => activate(event, () => onSelect(id))}
    >
      <title>{`${card.summary}. Select for details.`}</title>
      <rect
        className="twin-node-ring"
        x={x}
        y={y}
        width={box.w}
        height={box.h}
        rx={layout.compact ? 8 : 12}
        fill={selected ? SURFACE_SELECTED : SURFACE}
        stroke={selected ? '#22d3ee' : LINE}
        strokeWidth={selected ? 2 : 1}
      />
      <g opacity={card.dimmed ? 0.55 : 1}>
        <rect x={x} y={y + (layout.compact ? 10 : 14)} width={3} height={layout.compact ? 18 : 24} rx={1.5} fill={accent} />
        <text x={x + pad} y={y + (layout.compact ? 17 : 26)} fontSize={font.title} fill="#9aa8bf" fontWeight={500}>
          {card.title}
        </text>
        <text
          x={x + pad}
          y={y + (layout.compact ? 38 : 58)}
          fontSize={font.value}
          fontWeight={600}
          fill={card.dimmed ? '#94a3b8' : '#f1f5f9'}
          className="tabular"
        >
          {card.value}
        </text>
        {card.lines.map((line, index) => (
          <text
            key={index}
            x={x + pad}
            y={y + lineY[index]}
            fontSize={font.line}
            fill={TONE[line.tone ?? 'default']}
            className="tabular"
          >
            {line.text}
          </text>
        ))}
        {card.bar && (
          <g aria-hidden>
            <rect x={x + pad} y={barY} width={barW} height={4} rx={2} fill="rgba(148,163,184,0.16)" />
            {card.bar.map((segment, index) =>
              segment.fraction > 0 ? (
                <rect key={index} x={x + pad + starts[index]} y={barY} width={segment.fraction * barW} height={4} rx={2} fill={segment.color} />
              ) : null,
            )}
            {card.ticks?.map((tick, index) => (
              <rect key={`t${index}`} x={x + pad + tick * barW - 0.75} y={barY - 2} width={1.5} height={8} fill="#cbd5e1" opacity={0.7} />
            ))}
          </g>
        )}
      </g>
      {card.badge && (
        <g>
          <rect
            x={x + box.w - pad - (layout.compact ? 46 : card.badge.text.length * 7.4 + 16)}
            y={y + (layout.compact ? 6 : 12)}
            width={layout.compact ? 46 : card.badge.text.length * 7.4 + 16}
            height={layout.compact ? 15 : 20}
            rx={layout.compact ? 7.5 : 10}
            fill={card.badge.tone === 'danger' ? 'rgba(248,113,113,0.16)' : 'rgba(251,146,60,0.14)'}
            stroke={card.badge.tone === 'danger' ? DANGER : '#fb923c'}
            strokeOpacity={0.6}
          />
          <text
            x={x + box.w - pad - (layout.compact ? 23 : (card.badge.text.length * 7.4 + 16) / 2)}
            y={y + (layout.compact ? 16.5 : 26)}
            textAnchor="middle"
            fontSize={layout.compact ? 9 : 12}
            fontWeight={600}
            fill={card.badge.tone === 'danger' ? '#fecaca' : '#fed7aa'}
          >
            {card.badge.text}
          </text>
        </g>
      )}
      {card.dimmed && <desc>Grid outage: the grid supplies nothing this hour.</desc>}
    </g>
  )
}

/**
 * The campus as a live energy-flow diagram for one hour of one schedule. Custom SVG drawn by
 * React: no chart or graph library. Every number comes from `twinHour`.
 */
export function TwinMap({ data, layout, maxKw, animate, selected, onSelect }: TwinMapProps) {
  const { bus } = layout
  const busSelected = selected === 'bus'
  const balance = data.bus.supplyKw

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      className="block h-auto w-full select-none font-sans"
      role="group"
      aria-label={`Campus energy flows, ${formatHourRange(data.hour)}, ${data.view} schedule`}
      data-layout={layout.name}
    >
      <desc>
        {`Grid, solar and the battery supply the campus bus; the bus supplies critical buildings, flexible buildings and the EV hub. ` +
          (data.gridAvailable ? '' : 'The grid is in an outage this hour. ') +
          `Line width is proportional to power.`}
      </desc>

      {data.flows.map((flow) => (
        <FlowLine
          key={flow.id}
          flow={flow}
          edge={layout.edges[flow.id]}
          width={flow.state === 'active' ? flowWidth(flow.kw, maxKw, layout.stroke) : 1.5}
          animate={animate}
          layout={layout}
        />
      ))}

      <g
        className="twin-node"
        role="button"
        tabIndex={0}
        aria-pressed={busSelected}
        aria-label={`Campus bus: ${formatPower(balance)} in and out. Show the energy balance`}
        data-node="bus"
        onClick={() => onSelect('bus')}
        onKeyDown={(event) => activate(event, () => onSelect('bus'))}
      >
        <title>{`Campus bus: ${formatPower(balance)} supplied and used this hour. Select for the energy balance.`}</title>
        {/* A wider invisible hit area makes the thin bus easy to click and tap. */}
        <rect
          x={bus.x - (bus.w > bus.h ? 0 : 14)}
          y={bus.y - (bus.w > bus.h ? 14 : 0)}
          width={bus.w + (bus.w > bus.h ? 0 : 28)}
          height={bus.h + (bus.w > bus.h ? 28 : 0)}
          fill="transparent"
        />
        <rect
          className="twin-node-ring"
          x={bus.x}
          y={bus.y}
          width={bus.w}
          height={bus.h}
          rx={Math.min(bus.w, bus.h) / 2}
          fill={busSelected ? '#22d3ee' : '#cbd5e1'}
          fillOpacity={busSelected ? 0.9 : 0.75}
          stroke={busSelected ? '#22d3ee' : 'transparent'}
        />
        <text
          x={bus.label[0]}
          y={bus.label[1]}
          textAnchor="middle"
          fontSize={layout.compact ? 10 : 13}
          fill="#9aa8bf"
          fontWeight={500}
        >
          {layout.compact ? 'Campus bus' : `Campus bus · ${formatPower(balance)}`}
        </text>
      </g>

      {NODE_ORDER.map((id) => (
        <NodeCard
          key={id}
          id={id}
          box={layout.nodes[id]}
          card={cardModel(id, data, layout.compact)}
          layout={layout}
          selected={selected === id}
          onSelect={onSelect}
        />
      ))}
    </svg>
  )
}
