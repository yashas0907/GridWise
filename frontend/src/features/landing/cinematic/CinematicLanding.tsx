/**
 * The cinematic landing: one pinned 3D stage and a scroll-scrubbed timeline. As the visitor
 * scrolls, the camera flies over the real campus, the campus state follows the story (a day,
 * the baseline against the plan, a grid outage), and the headlines change composition through
 * Anybody's width (animated 62-125%) and weight (100-900) axes. Every number is read from two backend
 * runs by `storyNumbers`; everything is labelled as simulated.
 *
 * Composition rule: type and figures live in a zone (left, right, top or the results band) and
 * the camera frames the campus into the rest of the screen (see Stage3D `frame`), so text never
 * sits on the equipment it describes.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import type { OptimizationRunResponse } from '../../../api/types'
import { useMediaQuery } from '../../../design'
import { formatHourRange, formatHourSpans, formatInr, formatNumber, formatPercent } from '../../../domain/format'
import { maxFlowKw, twinHour, type TwinNodeId } from '../../../domain/twin'
import { seriesPath } from '../story'
import { stageAt, storyNumbers, type StageState } from './storyData'
import type { StageLayout } from './Stage3D'
import './cinematic.css'

const Stage3D = lazy(() => import('./Stage3D'))

const SCENE_NAMES = ['Campus', 'Problem', 'Plan', 'Outage', 'Result']
const HIGHLIGHT: Array<[number, number, TwinNodeId]> = [
  [0.17, 0.235, 'solar'],
  [0.235, 0.3, 'grid'],
  [0.3, 0.38, 'battery'],
]

const signed = (v: number, digits = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${formatNumber(Math.abs(v), digits)}%`

/** A line of words that can separate and reassemble; screen readers get the plain sentence. */
function Words({ text, className }: { text: string; className?: string }) {
  return (
    <span className={className} aria-label={text} role="text">
      {text.split(' ').map((w, i) => (
        <span key={i} className="cine-word" aria-hidden>
          {w}
        </span>
      ))}
    </span>
  )
}

/** `calm`: reduced motion requested. The story still follows the scroll; nothing moves on its own. */
export function CinematicLanding({ day, outage, calm = false }: { day: OptimizationRunResponse; outage: OptimizationRunResponse; calm?: boolean }) {
  const root = useRef<HTMLDivElement | null>(null)
  const progress = useRef(0)
  const wide = useMediaQuery('(min-width: 1024px)')
  const medium = useMediaQuery('(min-width: 768px)')
  const layout: StageLayout = wide ? 'wide' : medium ? 'medium' : 'narrow'
  const n = useMemo(() => storyNumbers(day, outage), [day, outage])
  const [stage, setStage] = useState<StageState>(() => stageAt(0, n.outageHours))
  const [highlight, setHighlight] = useState<TwinNodeId | null>(null)
  const run = stage.run === 'day' ? day : outage
  const data = twinHour(run, stage.view, stage.hour)
  const maxKw = useMemo(() => Math.max(maxFlowKw(day), maxFlowKw(outage)), [day, outage])
  // The timeline measures the screen once (gutters, title widths, travel distances), so a width
  // change rebuilds it at the current scroll position. Height is left out: phone address bars
  // change it constantly while scrolling.
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 0 : window.innerWidth))
  useEffect(() => {
    let timer = 0
    const onResize = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setWidth(window.innerWidth), 200)
    }
    window.addEventListener('resize', onResize)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('resize', onResize)
    }
  }, [])
  const curves = useMemo(() => {
    const b = day.baseline_schedule.grid_import_kw
    const o = day.optimized_schedule.grid_import_kw
    const max = Math.max(...b, ...o) * 1.1
    return { baseline: seriesPath(b, 600, 180, max), optimized: seriesPath(o, 600, 180, max) }
  }, [day])

  useEffect(() => {
    if (!root.current) return
    let cleanup: (() => void) | undefined
    let cancelled = false
    // Measure with the real typeface: on a first visit the web font can arrive after mount.
    const fontsReady = typeof document !== 'undefined' && document.fonts ? document.fonts.ready : Promise.resolve()
    void Promise.all([import('./cinematicMotion'), fontsReady]).then(([{ setupCinematic }]) => {
      if (cancelled || !root.current) return
      cleanup = setupCinematic(root.current, layout, calm, (p) => {
        progress.current = p
        const next = stageAt(p, n.outageHours)
        setStage((prev) => (prev.run === next.run && prev.view === next.view && prev.hour === next.hour && prev.scene === next.scene ? prev : next))
        const h = HIGHLIGHT.find(([a, b]) => p >= a && p < b)?.[2] ?? null
        setHighlight((prev) => (prev === h ? prev : h))
      })
    })
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [n.outageHours, layout, width, calm])

  const outageSpan = formatHourSpans(n.outageHours)

  return (
    <div ref={root} className="cine" data-cinematic data-layout={layout}>
      <div className="cine-stage" data-stage>
        <div className="cine-sky" aria-hidden />
        <div className="absolute inset-0">
          <Suspense fallback={null}>
            <Stage3D data={data} maxKw={maxKw} progress={progress} highlight={highlight} layout={layout} calm={calm} />
          </Suspense>
        </div>
        <div className="cine-shade" data-shade aria-hidden />

        {/* 1. The hook: tall condensed type on the left, the campus on the right. */}
        <div className="cine-layer zone-left cine-hook" data-s1-a>
          <h1 className="cine-display cine-hook-title">
            <Words text="Every campus" className="block" />
            <Words text="uses energy." className="block" />
          </h1>
          <p className="cine-lede" data-s1-lede>
            {/* The opening animates this inner span; the scroll timeline animates the paragraph. */}
            <span className="block" data-s1-lede-in>
              GridWise decides, hour by hour, when a campus should use solar, its battery or the grid, to cut the bill and keep the lights on in a blackout. Scroll to watch one simulated day, or{' '}
              <a href="#platform" className="cine-link">go straight to the platform</a>.
            </span>
          </p>
        </div>
        <p className="cine-layer zone-top cine-display cine-answer" data-s1-b>
          <Words text="Not every campus" className="block" />
          <Words text="uses it intelligently." className="block cine-brand" />
        </p>

        {/* 2. The energy problem: one figure at a time in the left column, the asset on the right. */}
        {(
          [
            ['demand', 'cine-accent-white', 'Campus demand peaks at', formatNumber(n.demandPeakKw, 0), 'kW', `at ${formatHourRange(n.demandPeakHour)}, when buildings and electric cars all draw power.`],
            ['solar', 'cine-accent-sun', 'Solar delivers up to', formatNumber(n.solarPeakKw, 0), 'kW', `${formatNumber(n.solarDayKwh, 0)} kWh over the day, but mostly at midday, hours before the evening rush.`],
            ['grid', 'cine-accent-grid', 'Without planning, the grid peaks at', formatNumber(n.baselinePeakKw, 0), 'kW', 'and the bill charges extra for every kilowatt of that peak.'],
            ['battery', 'cine-accent-violet', 'A battery holds', formatNumber(n.batteryKwh, 0), 'kWh', `and gives up to ${formatNumber(n.batteryKw, 0)} kW. The trick is knowing when to fill it, and when to use it.`],
          ] as const
        ).map(([key, accent, label, value, unit, note]) => (
          <div key={key} className={`cine-layer zone-left cine-stat ${accent}`} data-s2={key}>
            <p className="cine-label">{label}</p>
            <p className="cine-display cine-figure" data-figure>
              {value}
              <span className="cine-unit">{unit}</span>
            </p>
            <p className="cine-note">{note}</p>
          </div>
        ))}

        {/* 3. Intelligence: the title arrives centred, then settles top-left over the comparison. */}
        <div className="cine-layer cine-plan-title" data-s3-title>
          <p className="cine-kicker">Same campus. Same day.</p>
          <h2 className="cine-display cine-plan-head">
            <Words text="A smarter plan." className="cine-brand" />
          </h2>
        </div>
        <div className="cine-layer zone-left cine-panel cine-compare" data-s3-panel>
          <figure className="m-0" aria-label="Power taken from the grid over the day, without and with GridWise, scenario A">
            <figcaption className="cine-label">Power taken from the grid over the day</figcaption>
            <svg viewBox="0 0 600 190" className="mt-2 block w-full">
              {[0, 0.5, 1].map((f) => (
                <line key={f} x1={0} x2={600} y1={5 + 180 * f} y2={5 + 180 * f} stroke="rgb(245 237 227 / 0.08)" />
              ))}
              <path d={curves.baseline} transform="translate(0 5)" fill="none" stroke="var(--color-energy-flexible)" strokeWidth={2.2} strokeDasharray="1" pathLength={1} data-curve="baseline" />
              <path d={curves.optimized} transform="translate(0 5)" fill="none" stroke="var(--color-volt)" strokeWidth={3.2} strokeDasharray="1" pathLength={1} data-curve="optimized" />
            </svg>
            <div className="mt-2 flex gap-5 text-[13px] text-fg-muted">
              <span><span className="cine-swatch bg-energy-flexible" />Without GridWise</span>
              <span><span className="cine-swatch bg-volt" />With GridWise</span>
            </div>
          </figure>
          <dl className="cine-compare-grid">
            {[
              ['Peak grid use', signed(n.peakChangePct), n.peakChangePct <= 0],
              ['Total bill', signed(n.billChangePct), n.billChangePct <= 0],
              ['Carbon', signed(n.carbonChangePct), n.carbonChangePct <= 0],
            ].map(([label, value, good]) => (
              <div key={label as string} data-result>
                <dt className="cine-label">{label as string}</dt>
                <dd className={good ? 'cine-display cine-mid cine-good' : 'cine-display cine-mid cine-tradeoff'}>{value as string}</dd>
              </div>
            ))}
          </dl>
          <p className="cine-note">Same simulated day. Carbon can rise a little: a battery loses some energy, and the grid makes it up.</p>
        </div>
        <p className="cine-layer cine-badge" data-s3-badge aria-hidden>
          <span data-badge="baseline">Without GridWise</span>
          <span className="cine-badge-arrow">→</span>
          <span data-badge="optimized">With GridWise</span>
        </p>

        {/* 4. Resilience: the failure centred and loud, then the facts in the right column. */}
        <h2 className="cine-layer cine-display cine-fail" data-s4-fail>
          <Words text="The grid fails." />
        </h2>
        <div className="cine-layer zone-right cine-panel cine-hold" data-s4-hold>
          <p className="cine-display cine-hold-title">
            <Words text="Essential buildings" className="block" />
            <Words text="stay on." className="block cine-brand" />
          </p>
          <dl className="cine-hold-grid">
            <div>
              <dt className="cine-label">Essential power kept on</dt>
              <dd className="cine-display cine-mid cine-good">{formatPercent(n.criticalServed.optimized, 1)}</dd>
              <dd className="cine-note">without GridWise: {formatPercent(n.criticalServed.baseline, 1)}</dd>
            </div>
            <div>
              <dt className="cine-label">From the battery</dt>
              <dd className="cine-display cine-mid cine-violet">
                {formatNumber(n.batteryDuringOutageKwh, 0)}
                <span className="cine-unit">kWh</span>
              </dd>
              <dd className="cine-note">during the blackout</dd>
            </div>
          </dl>
          <p className="cine-note">
            Scenario C: no grid {outageSpan}. To keep labs, servers and safety systems running, less urgent use is paused: {formatPercent(n.flexibleServed.optimized, 0)} of it still runs.
          </p>
        </div>

        {/* 5. The result: an editorial band below the campus, gains and trade-offs side by side. */}
        <div className="cine-layer cine-results" data-s5>
          <h2 className="cine-display cine-results-title">
            <Words text="The result." />
          </h2>
          <dl className="cine-results-grid">
            <div>
              <dt className="cine-label">Peak grid use</dt>
              <dd className="cine-display cine-mid">{formatNumber(n.optimizedPeakKw, 0)}<span className="cine-unit">kW</span></dd>
              <dd className="cine-note"><span className="cine-good">{signed(n.peakChangePct)}</span> from {formatNumber(n.baselinePeakKw, 0)} kW</dd>
            </div>
            <div>
              <dt className="cine-label">Daily bill</dt>
              <dd className="cine-display cine-mid">{formatInr(n.billOptimized)}</dd>
              <dd className="cine-note"><span className="cine-good">{signed(n.billChangePct)}</span> from {formatInr(n.billBaseline)}</dd>
            </div>
            <div>
              <dt className="cine-label">Essential power, {n.outageHours.length} h blackout</dt>
              <dd className="cine-display cine-mid">{formatPercent(n.criticalServed.optimized, 1)}</dd>
              <dd className="cine-note">from {formatPercent(n.criticalServed.baseline, 1)}</dd>
            </div>
            <div>
              <dt className="cine-label">Trade-offs</dt>
              <dd className="cine-display cine-mid cine-tradeoff">{signed(n.carbonChangePct)}</dd>
              <dd className="cine-note">carbon on a normal day; {formatPercent(n.flexibleServed.optimized, 0)} of less urgent use kept running in the blackout</dd>
            </div>
          </dl>
          <p className="cine-note cine-disclaimer">Two simulated scenarios on an example campus, planned by GridWise’s optimizer. Not live data; GridWise doesn’t control real equipment.</p>
        </div>

        {/* Orientation: the chapter and the moment the campus is showing. */}
        <ol className="cine-rail" aria-hidden>
          {SCENE_NAMES.map((name, i) => (
            <li key={name} data-on={i === stage.scene || undefined}>
              <span className="cine-rail-name">{name}</span>
              <span className="cine-rail-dot" />
            </li>
          ))}
        </ol>
        <p className="cine-readout" aria-hidden>
          <span className={!data.gridAvailable ? 'cine-coral' : undefined}>
            {formatHourRange(stage.hour)}
            {!data.gridAvailable && ' · grid down'}
          </span>
          <span>
            {stage.run === 'day' ? 'Scenario A' : 'Scenario C'} · {stage.view === 'optimized' ? 'with GridWise' : 'without GridWise'} · simulated
          </span>
        </p>
      </div>
      <div className="cine-track" aria-hidden />
    </div>
  )
}
