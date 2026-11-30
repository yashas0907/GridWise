import { ArrowUpRight } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import type { OptimizationRunResponse } from '../../api/types'
import { StatusPill, useMediaQuery, useReducedMotion } from '../../design'
import { formatHourRange } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { dayMarkers, maxFlowKw, twinHour } from '../../domain/twin'
import { WIDE_LAYOUT_QUERY } from '../twin/layout'
import { TwinLegend } from '../twin/TwinLegend'
import { CampusRig } from '../campus/CampusRig'
import { HourRail } from './HourRail'
import { TwinTimeline } from '../twin/TwinTimeline'
import { usePlayback } from '../twin/usePlayback'

interface TwinHeroProps {
  run: OptimizationRunResponse
  view: ScheduleView
  hour: number
  setHour: (hour: number) => void
  /**
   * The shared ?preset&view&hour query string, so the full twin opens on the same moment.
   * null for a result /twin cannot show (an Optimization Studio run): no link, and nodes are
   * not selectable.
   */
  search: string | null
  /** Names the scenario on screen, e.g. "Studio: based on A - Normal campus day". */
  scenarioLabel?: string
}

/**
 * The Digital Twin as the centrepiece of the Command Center: the same map, timeline and
 * playback as /twin, for the selected preset, schedule and hour. Selecting a node opens the full
 * twin on that node.
 */
export function TwinHero({ run, view, hour, setHour, search, scenarioLabel }: TwinHeroProps) {
  const wide = useMediaQuery(WIDE_LAYOUT_QUERY)
  const reducedMotion = useReducedMotion()
  const navigate = useNavigate()
  const playback = usePlayback(hour, setHour)
  const data = twinHour(run, view, hour)
  const maxKw = maxFlowKw(run)

  return (
    <section
      aria-label="Digital Twin preview"
      className="min-w-0 overflow-hidden viewport rounded-hero border border-line bg-night"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 pt-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold text-fg">The campus right now</h2>
          <p className="mt-1 max-w-prose text-sm text-fg-muted">
            Where the power comes from and goes at {formatHourRange(hour)}, {view === 'optimized' ? 'with' : 'without'} GridWise{scenarioLabel ? ` (“${scenarioLabel}”)` : ''}. Simulated, not live.
            {search !== null && ' Click any part of the campus to explore it in the Digital Twin.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!data.gridAvailable && <StatusPill tone="critical">Blackout this hour</StatusPill>}
          {search !== null && (
            <Link
              to={`/twin${search}`}
              className="touch-target inline-flex items-center gap-1.5 rounded-control border border-accent/50 px-2.5 py-1.5 text-xs font-medium text-fg transition-colors hover:bg-accent/10"
            >
              Open in Digital Twin
              <ArrowUpRight aria-hidden size={14} />
            </Link>
          )}
        </div>
      </header>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <CampusRig
            data={data}
            maxKw={maxKw}
            animate={!reducedMotion}
            layout={wide ? 'wide' : 'narrow'}
            onSelect={search !== null ? (id) => navigate(`/twin${search}${search ? '&' : '?'}node=${id}`) : undefined}
            label={`Campus energy flows, ${formatHourRange(hour)}, ${view === 'optimized' ? 'with' : 'without'} GridWise`}
            className="block h-auto w-full select-none"
          />
          <div className="px-5 pb-4">
            <TwinLegend maxKw={maxKw} detail={false} />
          </div>
        </div>
        <aside aria-label="This hour, with and without GridWise" className="border-t border-line bg-surface-900/60 p-5 lg:border-l lg:border-t-0">
          <HourRail run={run} hour={hour} view={view} />
        </aside>
      </div>
      <div className="border-t border-line px-5 py-4">
        <TwinTimeline
          hour={hour}
          onHour={setHour}
          markers={dayMarkers(run, view)}
          playing={playback.playing}
          speed={playback.speed}
          onPlay={playback.play}
          onPause={playback.pause}
          onRestart={playback.restart}
          onSpeed={playback.setSpeed}
        />
      </div>
    </section>
  )
}
