import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react'
import { useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import type { OptimizationRunResponse } from '../../api/types'
import { LogoMark } from '../../app/Logo'
import { NAV_ITEMS } from '../../app/navigation'
import { ErrorPanel, HourScrubber, SegmentedControl, Skeleton, cn } from '../../design'
import { VIEWPORT_COLORS as ENERGY_COLORS } from '../../domain/energy'
import { formatEnergy, formatHour, formatHourRange, formatInr, formatPercent, formatPower } from '../../domain/format'
import type { ScheduleView } from '../../domain/resilience'
import { maxFlowKw, twinHour } from '../../domain/twin'
import { SCHEDULE_VIEWS } from '../shared/useScenarioParams'
import { CampusRig } from '../campus/CampusRig'
import { beatAt, blackoutData, dayBeats, revealData, seriesPath } from './story'

type Query = { data?: OptimizationRunResponse; isError: boolean; error: unknown; refetch: () => unknown }

function sceneLabel(run: OptimizationRunResponse, view: ScheduleView, hour: number) {
  const h = twinHour(run, view, hour)
  return `Simulated campus, ${run.scenario_name}, ${view} schedule, ${formatHourRange(hour)}: ${h.gridAvailable ? `grid importing ${formatPower(h.grid.importKw)}` : 'grid outage'}, solar ${formatPower(h.solar.usedKw)}, battery ${h.battery.mode}.`
}

export function LandingHeader() {
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-white/5 bg-night/70 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-5 sm:px-8">
        <Link to="/" className="flex items-center gap-2.5" aria-label="GridWise home">
          <LogoMark />
          <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-fg">GridWise</span>
        </Link>
        <nav aria-label="Workspaces" className="hidden items-center gap-1 lg:flex">
          {NAV_ITEMS.map((item) => (
            <Link key={item.path} to={item.path} className="rounded-control px-3 py-1.5 text-sm text-fg-muted transition-colors hover:text-fg">
              {item.shortLabel === 'Overview' ? 'Command Center' : item.shortLabel}
            </Link>
          ))}
        </nav>
        <Link to="/command" className="inline-flex items-center gap-1.5 rounded-full bg-[#f2b544] px-5 py-2 text-sm font-bold text-[#1a120c] transition-transform hover:scale-[1.04]">
          Enter the platform
          <ArrowRight aria-hidden size={15} />
        </Link>
      </div>
    </header>
  )
}

export function Hero({ day, outage }: { day: Query; outage: Query }) {
  const hour = 17
  const run = day.data
  const reveal = run ? revealData(run) : null
  const blackout = outage.data ? blackoutData(outage.data) : null
  return (
    <section aria-labelledby="hero-title" className="relative isolate flex min-h-[100svh] items-center overflow-hidden pt-14 lg:pt-16">
      <div aria-hidden className="landing-atmosphere absolute inset-0 -z-10" />
      <div aria-hidden className="landing-grain absolute inset-0 -z-10" />
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 items-center gap-6 px-5 pb-10 sm:px-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.3fr)] lg:gap-6">
        <div className="relative z-10 max-w-xl">
          <h1 id="hero-title" className="landing-display text-[2.9rem] font-semibold text-fg sm:text-[4.2rem] xl:text-[5rem]">
            <span data-hero-line className="block">Plan every hour</span>
            <span data-hero-line className="block">of campus energy.</span>
          </h1>
          <p data-hero-line className="mt-6 max-w-lg text-[18px] leading-relaxed text-fg-muted">
            GridWise decides, hour by hour, when a campus should use solar, its battery or the grid. It shows how much that
            saves compared with no planning, and which buildings stay powered when the grid fails.
          </p>
          <div data-hero-line className="mt-8 flex flex-wrap items-center gap-3">
            <Link to="/command" className="inline-flex items-center gap-2 rounded-full bg-[#f2b544] px-6 py-3 text-[15px] font-bold text-[#1a120c] transition-transform hover:scale-[1.03]">
              Enter the platform
              <ArrowRight aria-hidden size={16} />
            </Link>
            <a href="#story" className="inline-flex items-center gap-2 rounded-control border border-white/25 px-5 py-3 text-[15px] font-medium text-fg transition-colors hover:border-white/60">
              Watch the day unfold
              <ArrowDown aria-hidden size={16} />
            </a>
            <Link to="/twin" className="inline-flex items-center gap-2 rounded-control px-3 py-3 text-[15px] font-medium text-fg-muted underline decoration-white/30 underline-offset-4 transition-colors hover:text-fg">
              Explore the campus in 3D
              <ArrowUpRight aria-hidden size={16} />
            </Link>
          </div>
          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-white/10 pt-6">
            <HeroFact label="Peak grid use" value={reveal ? reveal.changes[0].delta : null} note="Scenario A, with GridWise" />
            <HeroFact label="Electricity bill" value={reveal ? reveal.changes[1].delta : null} note="Scenario A, with GridWise" />
            <HeroFact label="Essential power kept on" value={blackout ? formatPercent(blackout.criticalServed.optimized) : null} note={blackout ? `${blackout.outage.length} h blackout, ${formatPercent(blackout.criticalServed.baseline)} without GridWise` : 'Scenario C'} />
          </dl>
        </div>
        <div data-hero-scene className="relative -mx-5 order-first sm:mx-0 lg:order-none lg:-mr-10">
          <CampusRig
            data={run ? twinHour(run, 'optimized', hour) : null}
            animate
            maxKw={run ? maxFlowKw(run) : 500}
            label={run ? sceneLabel(run, 'optimized', hour) : 'Simulated campus, loading the GridWise plan'}
            className="h-auto w-full"
          />
          <p data-hero-meta className="landing-eyebrow mt-1 px-5 text-right text-[10px] text-fg-subtle sm:px-0">
            {run ? `${run.scenario_name} · with GridWise · ${formatHourRange(hour)} · simulated` : 'Planning the simulated day…'}
          </p>
        </div>
      </div>
      <p data-hero-meta className="landing-eyebrow absolute bottom-4 left-5 hidden text-[10px] text-fg-subtle sm:left-8 sm:block">
        Example campus data · Planned by an optimizer · Not live data
      </p>
    </section>
  )
}

function HeroFact({ label, value, note }: { label: string; value: string | null; note: string }) {
  return (
    <div data-hero-meta className="min-w-0">
      <dt className="text-[11px] leading-tight text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight text-fg tabular">{value ?? <Skeleton className="h-7 w-16" />}</dd>
      <dd className="mt-0.5 text-[10.5px] leading-snug text-fg-subtle">{note}</dd>
    </div>
  )
}

function SceneLoading({ query, label }: { query: Query; label: string }) {
  return query.isError ? (
    <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />
  ) : (
    <div className="flex aspect-[5/3] items-center justify-center rounded-hero border border-white/10 text-sm text-fg-subtle" aria-busy>
      {label}
    </div>
  )
}

export function DayStory({ day, clock, motion, onHour }: { day: Query; clock: number; motion: boolean; onHour: (hour: number) => void }) {
  const run = day.data
  const hour = Math.floor(clock)
  return (
    <section id="story" data-story aria-labelledby="story-title" className="landing-scene relative flex items-center overflow-hidden border-t border-white/5 bg-night py-20 lg:pb-4 lg:pt-20">
      <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 items-center gap-8 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.75fr)_minmax(0,1.25fr)]">
        <div className="min-w-0">
          <p className="landing-eyebrow text-[11px] text-volt">01 · One simulated day</p>
          <h2 id="story-title" className="landing-display mt-4 text-4xl font-semibold text-fg sm:text-5xl">24 hours, planned together.</h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-fg-muted">
            The optimizer plans the whole day at once. {motion ? 'Scroll to move through it, hour by hour.' : 'Choose an hour to see the plan.'}
          </p>
          {run ? <Beats run={run} hour={hour} /> : <SceneLoading query={day} label="Solving the simulated day…" />}
        </div>
        <div className="min-w-0">
          {run ? (
            <>
              <div className="relative">
                <div className="pointer-events-none absolute bottom-7 left-0 z-10">
                  <p className="font-mono text-4xl font-semibold tracking-tight text-fg tabular xl:text-5xl">{formatHour(hour)}</p>
                </div>
                <CampusRig data={twinHour(run, 'optimized', hour)} animate clock={clock} maxKw={maxFlowKw(run)} label={sceneLabel(run, 'optimized', hour)} className="mx-auto h-auto max-h-[58svh] w-full" />
                <p className="landing-eyebrow text-right text-[10px] text-fg-subtle">{run.scenario_name} · with GridWise · simulated</p>
              </div>
              <DayStrip run={run} hour={hour} />
              <HourReadout run={run} hour={hour} />
              {!motion && <HourScrubber hour={hour} onChange={onHour} label="Hour shown in the story" className="mt-4" />}
            </>
          ) : (
            <SceneLoading query={day} label="Solving the simulated day…" />
          )}
        </div>
      </div>
    </section>
  )
}

function Beats({ run, hour }: { run: OptimizationRunResponse; hour: number }) {
  const beats = dayBeats(run)
  const active = beatAt(beats, hour)
  return (
    <ol className="mt-8 space-y-1 border-l border-white/10">
      {beats.map((beat) => {
        const on = beat.id === active.id
        return (
          <li key={beat.id} aria-current={on ? 'step' : undefined} className="relative pl-5">
            <span aria-hidden className={cn('absolute -left-px top-1.5 h-[calc(100%-0.75rem)] w-0.5 rounded-full', on ? 'bg-volt' : 'bg-transparent')} />
            <p className="landing-eyebrow text-[10px] text-fg-subtle">
              {formatHour(beat.from)}–{formatHour(beat.to + 1)}
            </p>
            <h3 className={cn('mt-1 text-[15px] font-semibold transition-colors duration-500', on ? 'text-fg' : 'text-fg-subtle')}>{beat.title}</h3>
            <p className={cn('mt-1 text-sm leading-relaxed', on ? 'text-fg-muted' : 'line-clamp-1 text-fg-subtle')}>{beat.body}</p>
          </li>
        )
      })}
    </ol>
  )
}

/** Tariff across the day as a strip, with the hour marker. */
function DayStrip({ run, hour }: { run: OptimizationRunResponse; hour: number }) {
  const tariff = run.scenario.tariff_inr_per_kwh
  const min = Math.min(...tariff)
  const max = Math.max(...tariff)
  return (
    <div className="mt-2" aria-hidden>
      <div className="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
        {tariff.map((t, h) => (
          <div
            key={h}
            className={cn('h-2 rounded-[2px]', h === hour && 'ring-1 ring-volt ring-offset-1 ring-offset-night')}
            style={{ background: `rgb(60 242 154 / ${0.12 + 0.6 * ((t - min) / Math.max(1e-9, max - min))})` }}
          />
        ))}
      </div>
      <p className="mt-1.5 flex justify-between text-[10px] text-fg-subtle">
        <span>Tariff: darker is cheaper ({formatInr(min, 2)}–{formatInr(max, 2)}/kWh)</span>
        <span className="tabular">00:00–24:00</span>
      </p>
    </div>
  )
}

function HourReadout({ run, hour }: { run: OptimizationRunResponse; hour: number }) {
  const h = twinHour(run, 'optimized', hour)
  const items: Array<[string, string, string]> = [
    ['Grid', h.gridAvailable ? formatPower(h.grid.importKw) : 'Outage', ENERGY_COLORS.grid],
    ['Solar', formatPower(h.solar.usedKw), ENERGY_COLORS.solar],
    ['Battery', h.battery.mode === 'charging' ? `+${formatPower(h.battery.chargeKw)}` : h.battery.mode === 'discharging' ? `−${formatPower(h.battery.dischargeKw)}` : 'Idle', ENERGY_COLORS.battery],
    ['Campus demand', formatPower(h.totalDemandKw), '#f5ede3'],
  ]
  return (
    <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
      {items.map(([label, value, color]) => (
        <div key={label} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-[11px] text-fg-subtle">
            <span aria-hidden className="size-1.5 rounded-full" style={{ background: color }} />
            {label}
          </dt>
          <dd className="mt-0.5 text-lg font-semibold text-fg tabular">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const CHART = { w: 1000, h: 320 }

export function OptimizationReveal({ day }: { day: Query }) {
  const run = day.data
  const data = run ? revealData(run) : null
  const max = data ? Math.ceil((Math.max(...data.baseline, ...data.optimized) * 1.15) / 100) * 100 : 600
  const y = (kw: number) => CHART.h - (kw / max) * CHART.h
  const x = (h: number) => (h / 23) * CHART.w
  return (
    <section data-reveal aria-labelledby="reveal-title" className="landing-scene relative flex items-center overflow-hidden border-t border-white/5 bg-night py-20 lg:pb-4 lg:pt-20">
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(50%_60%_at_50%_100%,rgb(60_242_154/0.08),transparent_70%)]" />
      <div className="relative mx-auto w-full max-w-[1200px] px-5 sm:px-8">
        <p className="landing-eyebrow text-[11px] text-volt">02 · Without GridWise vs with GridWise</p>
        <h2 id="reveal-title" className="landing-display mt-4 max-w-3xl text-4xl font-semibold text-fg sm:text-5xl">
          Same campus, same day. A flatter grid.
        </h2>
        <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-fg-muted">
          Without GridWise, the campus follows simple fixed rules. GridWise plans all 24 hours at once. Below: power taken
          from the grid on{run ? ` ${run.scenario_name}` : ' the normal day'}, both ways.
        </p>
        {run && data ? (
          <>
            <svg viewBox={`-50 -40 ${CHART.w + 70} ${CHART.h + 70}`} className="mt-8 h-auto w-full" role="img" aria-label={`Power from the grid by hour. Without GridWise the peak is ${formatPower(data.baselinePeak)} at ${formatHour(data.baselinePeakHour)}; with GridWise it is ${formatPower(data.optimizedPeak)}, reached in ${data.plateauHours} hours.`}>
              <defs>
                <linearGradient id="reveal-opt" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#b2d86b" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#b2d86b" stopOpacity="0" />
                </linearGradient>
              </defs>
              {Array.from({ length: max / 100 + 1 }, (_, i) => i * 100).map((kw) => (
                <g key={kw}>
                  <line x1={0} x2={CHART.w} y1={y(kw)} y2={y(kw)} stroke="#3a263a" strokeWidth="1" />
                  <text x={-12} y={y(kw) + 4} textAnchor="end" fontSize="13" fill="#8e8191">{kw}</text>
                </g>
              ))}
              <text x={-12} y={-24} textAnchor="end" fontSize="12" fill="#8e8191">kW</text>
              {[0, 3, 6, 9, 12, 15, 18, 21, 23].map((h) => (
                <text key={h} x={x(h)} y={CHART.h + 24} textAnchor="middle" fontSize="13" fill="#8e8191">{formatHour(h)}</text>
              ))}
              <path d={`${seriesPath(data.optimized, CHART.w, CHART.h, max)} L${CHART.w} ${CHART.h} L0 ${CHART.h} Z`} fill="url(#reveal-opt)" data-reveal-step="optimized" />
              <path data-curve="baseline" pathLength={1} d={seriesPath(data.baseline, CHART.w, CHART.h, max)} fill="none" stroke="#a99c94" strokeWidth="2.5" strokeLinejoin="round" />
              <path data-curve="optimized" pathLength={1} d={seriesPath(data.optimized, CHART.w, CHART.h, max)} fill="none" stroke="#b2d86b" strokeWidth="3.5" strokeLinejoin="round" style={{ filter: 'drop-shadow(0 0 6px rgb(60 242 154 / 0.6))' }} />
              <g data-reveal-step="baseline">
                <line x1={0} x2={CHART.w} y1={y(data.baselinePeak)} y2={y(data.baselinePeak)} stroke="#ff5468" strokeDasharray="6 6" strokeWidth="1.5" />
                <circle cx={x(data.baselinePeakHour)} cy={y(data.baselinePeak)} r={6} fill="#ff5468" />
                <text x={x(data.baselinePeakHour) - 12} y={y(data.baselinePeak) - 12} textAnchor="end" fontSize="15" fill="#ff9aa6" fontWeight="600">
                  Without GridWise: peak {formatPower(data.baselinePeak)} at {formatHour(data.baselinePeakHour)}
                </text>
              </g>
              <g data-reveal-step="optimized">
                <line x1={0} x2={CHART.w} y1={y(data.optimizedPeak)} y2={y(data.optimizedPeak)} stroke="#b2d86b" strokeDasharray="6 6" strokeWidth="1.5" />
                <text x={x(4.2)} y={y(data.optimizedPeak) - 12} fontSize="15" fill="#b2d86b" fontWeight="600">
                  With GridWise: peak {formatPower(data.optimizedPeak)}, held flat for {data.plateauHours} h
                </text>
              </g>
            </svg>
            <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-xs text-fg-subtle" aria-hidden>
              <span className="flex items-center gap-2"><span className="h-0.5 w-6 bg-[#a99c94]" />Without GridWise (simple rules)</span>
              <span className="flex items-center gap-2"><span className="h-1 w-6 rounded-full bg-volt" />With GridWise</span>
            </div>
            <dl className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
              {data.changes.map((change) => (
                <div key={change.label} data-reveal-step="results" className="rounded-panel border border-white/10 bg-white/[0.02] p-5">
                  <dt className="text-xs text-fg-subtle">{change.label}</dt>
                  <dd className={cn('mt-2 text-3xl font-semibold tracking-tight tabular', change.better === true ? 'text-volt' : change.better === false ? 'text-[#ff9aa6]' : 'text-fg')}>
                    {change.delta}
                  </dd>
                  <dd className="mt-1 text-xs text-fg-muted tabular">
                    {change.baseline} → {change.optimized}
                  </dd>
                  {change.note && <dd className="mt-2 text-xs leading-relaxed text-fg-subtle">{change.note}</dd>}
                </div>
              ))}
            </dl>
            {!data.baselineFeasible && <p className="mt-4 text-xs text-warning">The baseline breaks a constraint in this scenario, so these changes compare against an infeasible reference.</p>}
          </>
        ) : (
          <div className="mt-8"><SceneLoading query={day} label="Solving both schedules…" /></div>
        )}
      </div>
    </section>
  )
}

export function Blackout({ outage, hour, motion, onHour, view, onView }: { outage: Query; hour: number; motion: boolean; onHour: (h: number) => void; view: ScheduleView; onView: (v: ScheduleView) => void }) {
  const run = outage.data
  const data = run ? blackoutData(run) : null
  const scale = data ? Math.max(data.criticalUnserved.baseline, data.criticalUnserved.optimized, 1) : 1
  const soFar = data ? { baseline: data.criticalUnservedByHour.baseline[hour], optimized: data.criticalUnservedByHour.optimized[hour] } : null
  const inOutage = data?.outage.includes(hour) ?? false
  return (
    <section data-blackout aria-labelledby="blackout-title" className="landing-scene relative flex items-center overflow-hidden border-t border-white/5 bg-night py-20 lg:pb-4 lg:pt-20">
      <div aria-hidden className={cn('absolute inset-0 transition-opacity duration-700 bg-[radial-gradient(55%_55%_at_70%_50%,rgb(248_113_113/0.10),transparent_70%)]', inOutage ? 'opacity-100' : 'opacity-0')} />
      <div className="relative mx-auto grid w-full max-w-[1440px] grid-cols-1 items-center gap-8 px-5 sm:px-8 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <div className="min-w-0">
          <p className="landing-eyebrow text-[11px] text-[#ff9aa6]">03 · When the grid fails</p>
          <h2 id="blackout-title" className="landing-display mt-4 text-4xl font-semibold text-fg sm:text-5xl">The grid goes dark. Essential buildings come first.</h2>
          {run && data && soFar ? (
            <>
              <p className="mt-4 max-w-md text-[15px] leading-relaxed text-fg-muted">
                In {run.scenario_name} the grid is down {data.outageLabel}. GridWise knows the blackout is coming and keeps labs,
                servers and safety systems powered first. Without GridWise, the campus only reacts once the power is gone.
              </p>
              <div className="mt-8 space-y-4" aria-live="off">
                <p className="text-xs text-fg-subtle">Essential power lost, up to {formatHour(hour)}</p>
                {(['baseline', 'optimized'] as const).map((schedule) => (
                  <div key={schedule}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-fg-muted">{schedule === 'baseline' ? 'Without GridWise' : 'With GridWise'}</span>
                      <span className="font-semibold text-fg tabular">{formatEnergy(soFar[schedule])}</span>
                    </div>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/5">
                      <div className={cn('h-full rounded-full transition-[width] duration-300', schedule === 'baseline' ? 'bg-[#ff5468]' : 'bg-volt')} style={{ width: `${(100 * soFar[schedule]) / scale}%` }} />
                    </div>
                  </div>
                ))}
              </div>
              <dl className="mt-8 grid grid-cols-2 gap-4 border-t border-white/10 pt-6">
                <div>
                  <dt className="text-[11px] text-fg-subtle">Essential power kept on</dt>
                  <dd className="mt-1 text-2xl font-semibold text-volt tabular">{formatPercent(data.criticalServed.optimized)}</dd>
                  <dd className="text-xs text-fg-subtle tabular">without GridWise {formatPercent(data.criticalServed.baseline)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] text-fg-subtle">Less urgent use paused</dt>
                  <dd className="mt-1 text-2xl font-semibold text-[#f6a874] tabular">{formatEnergy(data.flexibleUnserved.optimized, 0)}</dd>
                  <dd className="text-xs text-fg-subtle tabular">without GridWise {formatEnergy(data.flexibleUnserved.baseline, 0)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs leading-relaxed text-fg-subtle">
                The trade-off is honest: keeping essential buildings on means pausing more of the less urgent use.
              </p>
            </>
          ) : (
            <div className="mt-6"><SceneLoading query={outage} label="Solving the outage scenario…" /></div>
          )}
        </div>
        <div className="min-w-0">
          {run && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono text-4xl font-semibold tracking-tight tabular xl:text-5xl" style={{ color: inOutage ? '#ff9aa6' : '#f5ede3' }}>
                  {formatHour(hour)}
                  {inOutage && <span className="ml-3 align-middle font-sans text-sm font-medium text-[#ff9aa6]">Blackout</span>}
                </p>
                <SegmentedControl label="Schedule shown in the outage scene" options={SCHEDULE_VIEWS} value={view} onChange={onView} />
              </div>
              <CampusRig data={twinHour(run, view, hour)} animate maxKw={maxFlowKw(run)} label={sceneLabel(run, view, hour)} className="mx-auto h-auto max-h-[62svh] w-full" />
              <p className="landing-eyebrow text-[10px] text-fg-subtle">{run.scenario_name} · {view === 'optimized' ? 'with GridWise' : 'without GridWise'} · simulated</p>
              {!motion && <HourScrubber hour={hour} onChange={onHour} markedHours={data?.outage ?? []} markedLabel="Blackout" label="Hour shown in the outage scene" className="mt-4" />}
            </>
          )}
        </div>
      </div>
    </section>
  )
}

const ACCENTS = ['#f2b544', '#57bdb2', '#a98bf2', '#f2b544', '#e58bcf', '#f5ede3']

/** The last scene: the way in. The button wipes the screen in the brand's lime before navigating. */
export function PlatformEntry() {
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const enter = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    event.preventDefault()
    setLeaving(true)
    window.setTimeout(() => navigate('/command'), 520)
  }
  return (
    <section id="platform" aria-labelledby="platform-title" className="relative scroll-mt-16 overflow-hidden border-t border-white/5 bg-night py-28">
      <div className="mx-auto max-w-[1300px] px-5 sm:px-8">
        <p className="landing-display text-[clamp(3.5rem,11vw,10rem)] font-extrabold leading-[0.85] tracking-[-0.045em] text-fg">
          Enter
          <br />
          <span style={{ color: '#f2b544' }}>GridWise.</span>
        </p>
        <div className="mt-10 flex flex-wrap items-center gap-6">
          <Link
            to="/command"
            onClick={enter}
            className="group inline-flex items-center gap-3 rounded-full bg-[#f2b544] px-8 py-5 font-display text-xl font-bold text-[#1a120c] transition-transform hover:scale-[1.03]"
          >
            Enter the platform
            <ArrowRight aria-hidden size={22} className="transition-transform group-hover:translate-x-1" />
          </Link>
          <p className="max-w-md text-[15px] leading-relaxed text-fg-muted">Both scenarios are already planned, so every page opens instantly.</p>
        </div>
        <h2 id="platform-title" className="landing-display mt-24 max-w-3xl text-3xl font-bold text-fg sm:text-4xl">
          Six ways to explore a smarter day.
        </h2>
        <ul className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {NAV_ITEMS.map((item, i) => {
            const Icon = item.icon
            const accent = ACCENTS[i % ACCENTS.length]
            return (
              <li key={item.path} data-rise>
                <Link
                  to={item.path}
                  className="group relative flex h-full flex-col overflow-hidden rounded-[14px] border border-white/10 bg-white/[0.03] p-6 transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-white/30"
                >
                  <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] origin-left scale-x-[0.18] transition-transform duration-500 group-hover:scale-x-100" style={{ background: accent }} />
                  <span className="flex items-center justify-between">
                    <span className="flex size-11 items-center justify-center rounded-[10px]" style={{ background: `color-mix(in srgb, ${accent} 16%, transparent)`, color: accent }}>
                      <Icon aria-hidden size={20} />
                    </span>
                    <ArrowUpRight aria-hidden size={18} className="text-fg-subtle transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
                  </span>
                  <span className="mt-6 font-display text-2xl font-bold tracking-[-0.02em] text-fg">{item.label}</span>
                  <span className="mt-2 text-sm leading-relaxed text-fg-muted">{item.summary}</span>
                </Link>
              </li>
            )
          })}
        </ul>
      </div>
      <div aria-hidden className={cn('pointer-events-none fixed inset-0 z-[60] origin-bottom bg-[#f2b544] transition-transform duration-500 ease-[cubic-bezier(0.7,0,0.2,1)]', leaving ? 'scale-y-100' : 'scale-y-0')} />
    </section>
  )
}

export function LandingFooter() {
  return (
    <footer className="border-t border-white/5 bg-night py-10">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-3 px-5 text-xs leading-relaxed text-fg-subtle sm:px-8 md:flex-row md:items-center md:justify-between">
        <p>GridWise · HackGlobal 2026. A simulated example campus: not live data, and GridWise doesn’t control real equipment.</p>
        <p>Plans are made by a mathematical optimizer. The Copilot answers with fixed rules, not an AI chatbot.</p>
      </div>
    </footer>
  )
}
