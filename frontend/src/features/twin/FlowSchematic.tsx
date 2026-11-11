import { ENERGY_COLORS } from '../../domain/energy'

interface Node {
  id: string
  label: string
  x: number
  y: number
  color: string
}

const NODES: Node[] = [
  { id: 'grid', label: 'Grid', x: 70, y: 52, color: ENERGY_COLORS.grid },
  { id: 'solar', label: 'Solar', x: 70, y: 148, color: ENERGY_COLORS.solar },
  { id: 'battery', label: 'Battery', x: 230, y: 176, color: ENERGY_COLORS.battery },
  { id: 'critical', label: 'Critical load', x: 390, y: 40, color: ENERGY_COLORS.critical },
  { id: 'flexible', label: 'Flexible load', x: 390, y: 100, color: ENERGY_COLORS.flexible },
  { id: 'ev', label: 'EV fleet', x: 390, y: 160, color: ENERGY_COLORS.ev },
]

const BUS = { x: 230, y: 100 }

/**
 * The campus energy-flow layout without any values: where the Digital Twin will draw live
 * flows. Dashed links mean "no data yet".
 */
export function FlowSchematic({ caption = 'Flows appear here once the Digital Twin is built.' }: { caption?: string }) {
  return (
    <figure className="m-0">
      <svg viewBox="0 0 460 210" className="h-auto w-full" role="img" aria-label="Campus energy flow layout: grid, solar and battery connect through the campus bus to critical load, flexible load and the EV fleet. No values shown.">
        {NODES.map((node) => (
          <line
            key={`link-${node.id}`}
            x1={node.x}
            y1={node.y}
            x2={BUS.x}
            y2={BUS.y}
            stroke="rgba(148,163,184,0.28)"
            strokeWidth={1.25}
            strokeDasharray="3 5"
          />
        ))}
        <circle cx={BUS.x} cy={BUS.y} r={14} fill="#111A2C" stroke="rgba(148,163,184,0.35)" />
        <text x={BUS.x} y={BUS.y + 34} textAnchor="middle" className="fill-fg-subtle text-[10px]">
          Campus bus
        </text>
        {NODES.map((node) => {
          const right = node.x > BUS.x
          return (
            <g key={node.id}>
              <circle cx={node.x} cy={node.y} r={7} fill={node.color} fillOpacity={0.14} stroke={node.color} strokeWidth={1.5} />
              <text
                x={right ? node.x + 14 : node.x - 14}
                y={node.y + 4}
                textAnchor={right ? 'start' : 'end'}
                className="fill-fg-muted text-[11px]"
              >
                {node.label}
              </text>
            </g>
          )
        })}
      </svg>
      <figcaption className="mt-2 text-xs text-fg-subtle">{caption}</figcaption>
    </figure>
  )
}
