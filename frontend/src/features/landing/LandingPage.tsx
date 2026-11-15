import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { presetRunRequest, useRun } from '../../api/queries'
import { useMediaQuery } from '../../design'
import { CampusThemeContext } from '../campus/campusTheme'
import type { ScheduleView } from '../../domain/resilience'
import './landing.css'
import { SCROLL_SCENES_QUERY } from './motionQuery'
import { blackoutData } from './story'
import { Blackout, DayStory, Hero, LandingFooter, LandingHeader, OptimizationReveal, PlatformEntry } from './sections'
import { webglAvailable } from '../campus3d/webgl'

const CinematicLanding = lazy(() => import('./cinematic/CinematicLanding').then((m) => ({ default: m.CinematicLanding })))

/** The day story and the reveal use preset A; the outage story uses preset C (8-hour outage). */
const DAY_PRESET = 'normal_day'
const OUTAGE_PRESET = 'extended_grid_failure'

/**
 * The landing experience: a cinematic, scroll-driven walk through one optimized campus day,
 * the baseline-to-optimized reveal and a grid outage, built from real backend runs. It shares
 * its cache with the workspaces, so entering the platform afterwards solves nothing again.
 */
export function LandingPage() {
  const [params] = useSearchParams()
  const day = useRun(presetRunRequest(DAY_PRESET))
  const outage = useRun(presetRunRequest(OUTAGE_PRESET))
  // The cinematic story is the landing, always. A system request for reduced motion plays it in
  // calm mode: it still moves only as the visitor scrolls, with no ambient or automatic motion.
  const motion = useMediaQuery('(prefers-reduced-motion: no-preference)')
  // Pinned, scroll-scrubbed scenes on wide screens; elsewhere the scenes have hour controls.
  const scrollScenes = useMediaQuery(SCROLL_SCENES_QUERY)
  const [clock, setClock] = useState(0)
  const [blackoutHour, setBlackoutHour] = useState<number | null>(null)
  const [blackoutView, setBlackoutView] = useState<ScheduleView>('optimized')
  const rootRef = useRef<HTMLDivElement | null>(null)
  // The cinematic 3D story needs a wide screen, motion and WebGL; everyone else gets the
  // plain sections, which carry the same story and numbers.
  const [canDraw3d] = useState(webglAvailable)
  // Any width: phones get their own portrait composition of the same story.
  const cinematic = canDraw3d

  const outageHours = outage.data ? blackoutData(outage.data).outage : []
  const range: [number, number] = outageHours.length > 0 ? [Math.max(0, outageHours[0] - 2), Math.min(23, outageHours[outageHours.length - 1] + 1)] : [10, 23]
  const shownBlackoutHour = blackoutHour ?? (outageHours[0] ?? 12)
  const ready = Boolean(day.data && outage.data)
  const [rangeFrom, rangeTo] = range

  useEffect(() => {
    // The opening plays immediately, whatever the backend is doing.
    if (!motion || cinematic || !rootRef.current) return
    let cleanup: (() => void) | undefined
    let cancelled = false
    void import('./motion').then(({ playHeroIntro }) => {
      if (!cancelled && rootRef.current) cleanup = playHeroIntro(rootRef.current)
    })
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [motion, cinematic])

  useEffect(() => {
    // Scroll scenes are set up once the scenes have their real size (both runs loaded).
    if (!scrollScenes || cinematic || !ready || !rootRef.current) return
    let cleanup: (() => void) | undefined
    let cancelled = false
    void import('./motion').then(({ setupLandingMotion }) => {
      if (cancelled || !rootRef.current) return
      cleanup = setupLandingMotion(rootRef.current, {
        onStoryClock: (value) => setClock(Math.round(value * 4) / 4),
        onBlackoutHour: setBlackoutHour,
        blackoutRange: [rangeFrom, rangeTo],
      })
    })
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [scrollScenes, cinematic, ready, rangeFrom, rangeTo])

  // Links from before the landing page existed (/?preset=...) still open the Command Center.
  if (params.has('preset') || params.has('view') || params.has('hour')) {
    return <Navigate to={`/command?${params.toString()}`} replace />
  }

  return (
    // The landing campus is always the night campus, whatever the app theme.
    <CampusThemeContext.Provider value="dark">
    <div ref={rootRef} className="landing-root min-h-dvh bg-night text-fg">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface-700 focus:px-3 focus:py-2 focus:text-sm">
        Skip to content
      </a>
      <LandingHeader />
      <main id="main">
        {cinematic && day.data && outage.data ? (
          <Suspense fallback={<div className="h-svh" />}>
            <CinematicLanding day={day.data} outage={outage.data} calm={!motion} />
          </Suspense>
        ) : cinematic && !(day.isError || outage.isError) ? (
          <div className="grid h-svh place-items-center text-fg-muted" role="status">
            Solving the simulated campus day…
          </div>
        ) : (
          <>
            <Hero day={day} outage={outage} />
            <DayStory day={day} clock={clock} motion={scrollScenes} onHour={(h) => setClock(h)} />
            <OptimizationReveal day={day} />
            <Blackout outage={outage} hour={shownBlackoutHour} motion={scrollScenes} onHour={setBlackoutHour} view={blackoutView} onView={setBlackoutView} />
          </>
        )}
        <PlatformEntry />
      </main>
      <LandingFooter />
    </div>
    </CampusThemeContext.Provider>
  )
}
