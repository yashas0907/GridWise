import { Crosshair, Maximize2, RotateCcw, RotateCw, ZoomIn, ZoomOut } from 'lucide-react'
import { Component, lazy, Suspense, useState, type KeyboardEvent, type ReactNode } from 'react'
import { formatHourRange, formatPower } from '../../domain/format'
import type { TwinHour, TwinNodeId } from '../../domain/twin'
import { NODE_TITLES } from '../twin/cards'
import type { CameraCommand } from './Campus3D'

const Campus3D = lazy(() => import('./Campus3D'))

/** If WebGL fails mid-session (lost context, driver error), show the 2D map instead. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const TOOLS: Array<{ kind: CameraCommand['kind']; label: string; icon: typeof ZoomIn; key: string }> = [
  { kind: 'zoomIn', label: 'Zoom in', icon: ZoomIn, key: '+' },
  { kind: 'zoomOut', label: 'Zoom out', icon: ZoomOut, key: '−' },
  { kind: 'rotateLeft', label: 'Rotate left', icon: RotateCcw, key: '←' },
  { kind: 'rotateRight', label: 'Rotate right', icon: RotateCw, key: '→' },
  { kind: 'focus', label: 'Focus on the selected equipment', icon: Crosshair, key: 'F' },
  { kind: 'home', label: 'Show the whole campus', icon: Maximize2, key: 'Home' },
]

interface Twin3DViewProps {
  data: TwinHour
  maxKw: number
  animate: boolean
  selected: TwinNodeId
  onSelect: (id: TwinNodeId) => void
  /** The 2D map, shown while the 3D view loads and if it cannot run. */
  fallback: ReactNode
}

/**
 * The interactive 3D campus with its camera controls. Drag to orbit, scroll or pinch to zoom,
 * click equipment to inspect it; every control also has a button and a key.
 */
export function Twin3DView({ data, maxKw, animate, selected, onSelect, fallback }: Twin3DViewProps) {
  const [command, setCommand] = useState<CameraCommand | null>(null)
  const run = (kind: CameraCommand['kind']) => setCommand((c) => ({ kind, n: (c?.n ?? 0) + 1 }))
  const select = (id: TwinNodeId) => {
    onSelect(id)
    setCommand((c) => ({ kind: 'focus', n: (c?.n ?? 0) + 1 }))
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const map: Record<string, CameraCommand['kind']> = { '+': 'zoomIn', '=': 'zoomIn', '-': 'zoomOut', ArrowLeft: 'rotateLeft', ArrowRight: 'rotateRight', f: 'focus', F: 'focus', Home: 'home', '0': 'home' }
    const kind = map[event.key]
    if (!kind) return
    event.preventDefault()
    run(kind)
  }

  const summary =
    `3D campus, ${formatHourRange(data.hour)}, ${data.view === 'optimized' ? 'with' : 'without'} GridWise. ` +
    (data.gridAvailable ? `Grid supplying ${formatPower(data.grid.importKw)}. ` : 'Blackout: the grid line is cut. ') +
    `Solar ${formatPower(data.solar.usedKw)}. Battery ${data.battery.mode}. Selected: ${NODE_TITLES[selected]}. ` +
    'Use the plus and minus keys to zoom, the arrow keys to rotate, F to focus and Home for the whole campus. The equipment list beside the view selects equipment.'

  return (
    <div className="relative">
      <div
        role="application"
        tabIndex={0}
        aria-label={summary}
        onKeyDown={onKey}
        className="relative aspect-[4/3] max-h-[78vh] min-h-[340px] w-full outline-none focus-visible:ring-2 focus-visible:ring-fg/70 sm:aspect-[16/10] lg:aspect-[16/9]"
        data-view="3d"
      >
        <Fallback fallback={fallback}>
          <Suspense
            fallback={
              <div className="absolute inset-0 grid place-items-center text-sm text-fg-muted" role="status">
                Loading the 3D campus…
              </div>
            }
          >
            <Campus3D data={data} maxKw={maxKw} animate={animate} selected={selected} onSelect={select} command={command} />
          </Suspense>
        </Fallback>
      </div>
      <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-between gap-2">
        <p className="pointer-events-none hidden rounded-control bg-night/80 px-2.5 py-1.5 text-xs text-fg-muted backdrop-blur-sm sm:block">
          Drag to turn · Scroll or pinch to zoom · Click anything for details
        </p>
        <div role="toolbar" aria-label="Camera" className="pointer-events-auto flex gap-1 rounded-control bg-night/85 p-1 backdrop-blur-sm">
          {TOOLS.map(({ kind, label, icon: Icon, key }) => (
            <button
              key={kind}
              type="button"
              onClick={() => run(kind)}
              aria-label={label}
              title={`${label} (${key})`}
              className="grid size-9 place-items-center rounded-control text-fg-muted transition-colors hover:bg-white/10 hover:text-fg"
            >
              <Icon aria-hidden size={17} />
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
