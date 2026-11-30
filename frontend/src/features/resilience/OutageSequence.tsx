import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { OptimizationRunResponse } from '../../api/types'
import { cn, PRIMARY_BUTTON, SegmentedControl, useMediaQuery, useReducedMotion } from '../../design'
import { formatHourRange, formatPercent } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { maxFlowKw, twinHour } from '../../domain/twin'
import { CampusRig } from '../campus/CampusRig'
import { WIDE_LAYOUT_QUERY } from '../twin/layout'
import { outagePhase, scheduleResponse, sequenceHours } from './model'
import { OutageTimeline } from './OutageTimeline'

const STEP_MS = 1400
const VIEWS: Array<{ value: ScheduleView; label: string }> = [
  { value: 'baseline', label: 'Without GridWise' },
  { value: 'optimized', label: 'With GridWise' },
]
const TITLES: Record<ScheduleView, { title: string; note: string }> = {
  baseline: { title: 'Without GridWise', note: 'simple rules, reacts as it happens' },
  optimized: { title: 'With GridWise', note: 'planned for the whole day' },
}
const PHASE_TONE = {
  normal: 'border-line text-fg-muted',
  failure: 'border-danger/50 bg-danger/10 text-danger',
  during: 'border-danger/40 text-danger',
  restored: 'border-emerald/40 text-emerald',
} as const

/** Steps through the outage hours of the run. The timer only picks the hour shown. */
function useSequence(hours: number[], hour: number, setHour: (hour: number) => void) {
  const [playing, setPlaying] = useState(false)
  const setRef = useRef(setHour)
  useEffect(() => {
    setRef.current = setHour
  })
  const at = hours.indexOf(hour)
  const running = playing && at >= 0 && at < hours.length - 1
  useEffect(() => {
    if (!running) return
    const timer = window.setTimeout(() => {
      setRef.current(hours[at + 1])
      // Stop on the last hour of the sequence.
      if (at + 1 >= hours.length - 1) setPlaying(false)
    }, STEP_MS)
    return () => window.clearTimeout(timer)
  }, [running, at, hours])
  return {
    playing: running,
    // Always from the hour before the grid fails, so the sequence reads as one story.
    play: () => {
      setHour(hours[0])
      setPlaying(true)
    },
    pause: () => setPlaying(false),
  }
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warn' }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-fg-subtle">{label}</dt>
      <dd className={cn('font-mono text-base font-semibold tabular', tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-energy-unserved-flexible' : 'text-fg')}>{value}</dd>
    </div>
  )
}

function CampusPane({ run, view, hour, maxKw, animate, wide }: { run: OptimizationRunResponse; view: ScheduleView; hour: number; maxKw: number; animate: boolean; wide: boolean }) {
  const data = twinHour(run, view, hour)
  const response = scheduleResponse(run, view, hour)
  const soc = data.battery.socEndKwh === null ? null : (100 * data.battery.socEndKwh) / data.battery.capacityKwh
  const pct = (v: number | null) => (v === null ? 'No demand' : formatPercent(v, 0))
  return (
    <figure className="min-w-0">
      <figcaption className="flex items-baseline justify-between gap-3 px-4 pt-3 sm:px-5">
        <span className="text-sm font-semibold text-fg">
          {TITLES[view].title}
          <span className="ml-2 font-normal text-fg-subtle">{TITLES[view].note}</span>
        </span>
      </figcaption>
      <CampusRig
        data={data}
        maxKw={maxKw}
        animate={animate}
        layout="narrow"
        label={`Campus ${TITLES[view].title.toLowerCase()}, ${formatHourRange(hour)}. ${response}`}
        className={cn('block h-auto w-full', wide && 'max-h-[340px]')}
      />
      <div className="space-y-3 px-4 pb-4 sm:px-5">
        <p className="min-h-[2.5rem] text-sm leading-snug text-fg-muted">{response}</p>
        <dl className="grid grid-cols-3 gap-3 border-t border-line pt-3">
          <Stat label="Essential powered" value={pct(data.critical.servedPercent)} tone={(data.critical.unservedKw ?? 0) > 0.05 ? 'danger' : undefined} />
          <Stat label="Flexible powered" value={pct(data.flexible.servedPercent)} tone={(data.flexible.unservedKw ?? 0) > 0.05 ? 'warn' : undefined} />
          <Stat label="Battery level" value={soc === null ? '—' : formatPercent(soc, 0)} />
        </dl>
      </div>
    </figure>
  )
}

/**
 * The outage as a sequence: the same hour on both campuses, side by side, with a strip that
 * shows the whole day. Play steps through the outage hours of this scenario; every state on
 * screen is the backend's value for that hour.
 */
export function OutageSequence({ run, hour, setHour, view, setView }: { run: OptimizationRunResponse; hour: number; setHour: (hour: number) => void; view: ScheduleView; setView: (view: ScheduleView) => void }) {
  const wide = useMediaQuery(WIDE_LAYOUT_QUERY)
  const reducedMotion = useReducedMotion()
  const hours = useMemo(() => sequenceHours(run), [run])
  const sequence = useSequence(hours, hour, setHour)
  const maxKw = maxFlowKw(run)
  const phase = outagePhase(run, hour)
  const shown: ScheduleView[] = wide ? ['baseline', 'optimized'] : [view]

  return (
    <section aria-label="Blackout, step by step" className="min-w-0 viewport overflow-hidden rounded-hero border border-line bg-night">
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-fg">The blackout, step by step</h2>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">
            The same hour, without and with GridWise. {hours.length > 0 ? 'Press Play to watch the blackout hour by hour.' : 'There is no blackout in this scenario.'} Simulated, not live.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!wide && <SegmentedControl label="Campus shown" options={VIEWS} value={view} onChange={setView} />}
          {hours.length > 0 && (
            <button
              type="button"
              onClick={sequence.playing ? sequence.pause : sequence.play}
              className={PRIMARY_BUTTON}
            >
              {sequence.playing ? <Pause aria-hidden size={14} /> : <Play aria-hidden size={14} />}
              {sequence.playing ? 'Pause' : 'Play the outage'}
            </button>
          )}
        </div>
      </header>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-line bg-surface-900/50 px-4 py-2 sm:px-5" aria-live="polite">
        <span className="font-mono text-sm font-semibold text-fg tabular">{formatHourRange(hour)}</span>
        <span className={cn('rounded-control border px-2 py-0.5 text-xs font-medium', PHASE_TONE[phase.phase])}>{phase.headline}</span>
      </div>

      <div className={cn('grid grid-cols-1', wide && 'md:grid-cols-2 md:divide-x md:divide-line')}>
        {shown.map((v) => (
          <CampusPane key={v} run={run} view={v} hour={hour} maxKw={maxKw} animate={!reducedMotion} wide={wide} />
        ))}
      </div>

      <div className="border-t border-line px-3 py-4 sm:px-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-medium text-fg-muted">The whole day · select an hour</h3>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="Earlier hour" disabled={hour <= 0} onClick={() => setHour(hour - 1)} className="touch-square rounded-control border border-line-strong p-1.5 text-fg-muted hover:text-fg disabled:opacity-40">
              <ChevronLeft aria-hidden size={16} />
            </button>
            <button type="button" aria-label="Later hour" disabled={hour >= 23} onClick={() => setHour(hour + 1)} className="touch-square rounded-control border border-line-strong p-1.5 text-fg-muted hover:text-fg disabled:opacity-40">
              <ChevronRight aria-hidden size={16} />
            </button>
          </div>
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Blackout timeline, scrolls sideways on small screens">
          <div className="min-w-[620px]">
            <OutageTimeline run={run} hour={hour} onHour={setHour} />
          </div>
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-fg-subtle" aria-label="Timeline legend">
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0.5 w-4 bg-volt" />Battery, with GridWise</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-0 w-4 border-t border-dashed border-[color:var(--chart-baseline)]" />Battery, without GridWise</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-energy-critical/80" />Share powered</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-danger" />Essential power lost</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-energy-unserved-flexible" />Flexible use paused</li>
          <li className="inline-flex items-center gap-1.5"><span aria-hidden className="h-2.5 w-3 rounded-[2px] bg-danger/20" />Blackout</li>
        </ul>
      </div>
    </section>
  )
}
