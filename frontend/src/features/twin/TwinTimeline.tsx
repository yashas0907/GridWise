import { usePaint } from '../campus/campusTheme'
import { Pause, Play, RotateCcw } from 'lucide-react'
import { cn, HourScrubber, PRIMARY_BUTTON, SegmentedControl } from '../../design'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatHour, formatHourRange, formatPower } from '../../domain/format'
import { FLOW_EPSILON_KW, type DayMarker } from '../../domain/twin'
import { SPEEDS, type Speed } from './usePlayback'

const SPEED_OPTIONS = SPEEDS.map((value) => ({ value, label: `${value}×` }))

interface TwinTimelineProps {
  hour: number
  onHour: (hour: number) => void
  markers: DayMarker[]
  playing: boolean
  speed: Speed
  onPlay: () => void
  onPause: () => void
  onRestart: () => void
  onSpeed: (speed: Speed) => void
}

function markerLabel(m: DayMarker): string {
  const parts = [m.outage ? 'blackout' : 'grid on']
  if (m.criticalUnservedKw !== null && m.criticalUnservedKw > FLOW_EPSILON_KW) parts.push(`${formatPower(m.criticalUnservedKw)} essential power lost`)
  if (m.flexibleUnservedKw !== null && m.flexibleUnservedKw > FLOW_EPSILON_KW) parts.push(`${formatPower(m.flexibleUnservedKw)} flexible use paused`)
  if (m.batteryMode === 'charging' || m.batteryMode === 'discharging') parts.push(m.batteryMode === 'charging' ? 'battery filling' : 'battery giving power')
  return `${formatHourRange(m.hour)}: ${parts.join(', ')}`
}

const controlButton =
  'touch-target inline-flex items-center gap-1.5 rounded-control border border-line-strong px-2.5 py-1.5 text-xs font-medium text-fg-muted transition-colors hover:text-fg'

/**
 * Hour selection and playback. The range input is the keyboard control; the day strip under
 * it marks outages, unserved load and battery activity from the selected schedule, and its
 * cells can also be clicked.
 */
export function TwinTimeline({ hour, onHour, markers, playing, speed, onPlay, onPause, onRestart, onSpeed }: TwinTimelineProps) {
  const paint = usePaint()
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={playing ? onPause : onPlay}
          className={PRIMARY_BUTTON}
          aria-label={playing ? 'Pause playback' : 'Play through the day'}
        >
          {playing ? <Pause aria-hidden size={14} /> : <Play aria-hidden size={14} />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <button type="button" onClick={onRestart} className={controlButton} aria-label="Restart from 00:00">
          <RotateCcw aria-hidden size={14} />
          Restart
        </button>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-fg-subtle">
            Speed
          </span>
          <SegmentedControl label="Playback speed" options={SPEED_OPTIONS} value={speed} onChange={onSpeed} />
        </div>
      </div>

      <HourScrubber hour={hour} onChange={onHour} label="Hour shown in the twin" />

      <div>
        <div className="grid grid-cols-24 gap-px" role="list" aria-label="Day at a glance">
          {markers.map((m) => {
            const critical = m.criticalUnservedKw !== null && m.criticalUnservedKw > FLOW_EPSILON_KW
            const flexible = m.flexibleUnservedKw !== null && m.flexibleUnservedKw > FLOW_EPSILON_KW
            return (
              <div role="listitem" key={m.hour} className="min-w-0">
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => onHour(m.hour)}
                  aria-label={markerLabel(m)}
                  aria-current={m.hour === hour ? 'true' : undefined}
                  data-outage={m.outage || undefined}
                  className={cn(
                    'relative flex h-9 w-full flex-col items-center justify-end gap-0.5 rounded-[3px] pb-1',
                    m.outage ? 'bg-danger/20' : 'bg-surface-800',
                    m.hour === hour && 'ring-2 ring-accent ring-inset',
                  )}
                >
                  {m.batteryMode !== 'idle' && m.batteryMode !== 'unavailable' && (
                    <span
                      aria-hidden
                      className="absolute top-1 h-0.5 w-2/3 rounded-full"
                      style={{ backgroundColor: paint(ENERGY_COLORS.battery), opacity: m.batteryMode === 'discharging' ? 1 : 0.45 }}
                    />
                  )}
                  {critical && <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: paint(ENERGY_COLORS.unservedCritical) }} />}
                  {flexible && <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: paint(ENERGY_COLORS.unservedFlexible) }} />}
                </button>
              </div>
            )
          })}
        </div>
        <div aria-hidden className="mt-1 flex justify-between text-[11px] text-fg-subtle tabular">
          {[0, 6, 12, 18, 24].map((h) => (
            <span key={h}>{formatHour(h)}</span>
          ))}
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-subtle" aria-label="Day strip legend">
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-3 w-3.5 rounded-[2px] bg-danger/20" /> Blackout
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: paint(ENERGY_COLORS.unservedCritical) }} /> Essential power lost
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-1.5 rounded-full" style={{ backgroundColor: paint(ENERGY_COLORS.unservedFlexible) }} /> Flexible use paused
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ backgroundColor: paint(ENERGY_COLORS.battery) }} /> Battery giving power
            (faint: filling)
          </li>
        </ul>
      </div>
    </div>
  )
}
