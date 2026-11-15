import { useEffect, useState } from 'react'
import { usePresetRuns, usePresets } from '../../api/queries'
import type { OptimizationRunResponse } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { EmptyState, ErrorPanel, Panel, SegmentedControl, Skeleton } from '../../design'
import { formatHourRange } from '../../domain/format'
import { EnergyOverview } from '../command-center/EnergyOverview'
import { PerformanceKpis } from '../command-center/PerformanceKpis'
import { situation } from '../command-center/situation'
import { AssumptionsPanel } from '../resilience/AssumptionsPanel'
import { PresetSelect } from '../shared/PresetSelect'
import { SCHEDULE_VIEWS, useScenarioParams } from '../shared/useScenarioParams'
import { TwinDataTable } from '../twin/TwinDataTable'
import { MoreDetail, PairTable, Section } from './AnalyticsParts'
import { energyTotals, matrixRow, SCOPE_LABEL, solarAndBattery } from './analyticsModel'
import { CarbonAnalysis } from './CarbonAnalysis'
import { CostBreakdown } from './CostBreakdown'
import { ExportPanel } from './ExportPanel'
import { ResilienceAnalytics } from './ResilienceAnalytics'
import { ScenarioMatrix } from './ScenarioMatrix'
import { EnergySankey } from './viz/EnergySankey'
import { HourlyHeatmap } from './viz/HourlyHeatmap'
import { LoadDurationCurve } from './viz/LoadDurationCurve'
import { presetTarget, useRegisterCopilotContext } from '../copilot/copilotStore'


const SECTIONS = [
  { id: 'overview', label: 'Findings' },
  { id: 'energy', label: 'Energy' },
  { id: 'economics', label: 'Economics' },
  { id: 'carbon', label: 'Carbon' },
  { id: 'resilience', label: 'Resilience' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'assumptions', label: 'Assumptions' },
  { id: 'exports', label: 'Exports' },
] as const

/** The moment the print dialog opened, from this browser's clock (set by the beforeprint event). */
function PrintedAt() {
  const [printedAt, setPrintedAt] = useState<string | null>(null)
  useEffect(() => {
    const onBeforePrint = () => {
      setPrintedAt(new Date().toLocaleString('en-GB'))
      document.querySelectorAll<HTMLDetailsElement>('main details').forEach((details) => (details.open = true))
    }
    window.addEventListener('beforeprint', onBeforePrint)
    return () => window.removeEventListener('beforeprint', onBeforePrint)
  }, [])
  return printedAt ? <>Printed {printedAt} (this browser’s clock).</> : null
}

/** The answer first: what this run shows, in sentences built from its own numbers. */
function KeyFindings({ run }: { run: OptimizationRunResponse }) {
  const s = situation(run)
  const sentences = [s.scenario, s.plan, s.billReason, s.caveat].filter((line): line is string => Boolean(line))
  return (
    <Panel title="Key findings" description="Written from this run’s own numbers by fixed rules. The sections below show the evidence.">
      <ul className="space-y-2">
        {sentences.map((line) => (
          <li key={line} className="flex gap-2.5 text-[15px] leading-relaxed text-fg">
            <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-fg-subtle" />
            <span>{line}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function SectionNav() {
  return (
    <nav aria-label="Analytics sections" className="sticky top-14 z-20 -mx-4 border-b border-line bg-ink-950/90 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 print:hidden">
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {SECTIONS.map((section) => (
          <li key={section.id} className="shrink-0">
            <a href={`#${section.id}`} className="block rounded-control px-3 py-1.5 text-sm text-fg-muted transition-colors hover:bg-surface-800 hover:text-fg">
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

const COPILOT_OWNER = Symbol('analytics')

export function AnalyticsPage() {
  const presets = usePresets()
  const { presetId, view, hour, selectPreset, setView, setHour } = useScenarioParams(presets.data)
  // All five presets, with the same cache keys as the Command Center, Twin and Resilience Center.
  const runs = usePresetRuns(presets.data?.map((preset) => preset.id) ?? [])
  const entries = (presets.data ?? []).map((preset, index) => ({ preset, query: runs[index] }))
  const selected = entries.find((entry) => entry.preset.id === presetId)
  const run = selected?.query.data
  const matrix = entries.flatMap((entry) => (entry.query.data ? [matrixRow(entry.preset, entry.query.data)] : []))
  const nav = NAV_ITEMS.find((item) => item.path === '/analytics')
  useRegisterCopilotContext(presetTarget('analytics', presetId, run, view, hour), COPILOT_OWNER)

  return (
    <>
      <div className="print:hidden">
        <PageHeader title="Analytics" description={nav?.summary ?? ''} />
      </div>

      {/* Shown only on paper: what this report is. */}
      <header className="analytics-print-header hidden print:block">
        <p className="text-xs uppercase tracking-wide">GridWise analytics report</p>
        <h1 className="text-2xl font-semibold">{selected ? selected.preset.name : 'Analytics'}</h1>
        <p className="text-sm">
          Schedule shown in hourly charts: {view}. <PrintedAt />
        </p>
      </header>

      <p role="note" className="mb-4 text-sm font-medium text-fg-muted">
        {SCOPE_LABEL}
      </p>

      {presets.isPending ? (
        <div aria-busy aria-label="Loading scenarios">
          <Skeleton className="h-24 w-full rounded-panel" />
        </div>
      ) : presets.isError ? (
        <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
      ) : presets.data.length === 0 || !presetId ? (
        <EmptyState title="No scenarios available" description="The backend returned no presets, so there is nothing to analyse." />
      ) : (
        <div className="space-y-6">
          <section aria-label="Analytics controls" className="flex flex-col gap-4 rounded-panel border border-line bg-surface-900 px-5 py-4 lg:flex-row lg:items-end lg:justify-between print:hidden">
            <PresetSelect presets={presets.data} value={presetId} onChange={selectPreset} className="min-w-0 flex-1" />
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-fg-subtle">Schedule in hourly charts</span>
              <SegmentedControl label="Schedule shown" options={SCHEDULE_VIEWS} value={view} onChange={setView} size="md" />
            </div>
          </section>

          <SectionNav />

          {!selected || selected.query.isPending ? (
            <div className="space-y-4" aria-busy aria-label="Loading the selected preset">
              <Skeleton className="h-32 w-full rounded-panel" />
              <Skeleton className="h-80 w-full rounded-panel" />
            </div>
          ) : selected.query.isError ? (
            <ErrorPanel error={selected.query.error} onRetry={() => void selected.query.refetch()} />
          ) : run ? (
            <>
              <Section id="overview" title="What did the optimizer change?" intro={`${selected.preset.name}: the optimized schedule against the simple rule-based baseline over the whole simulated day.`}>
                <KeyFindings run={run} />
                <PerformanceKpis run={run} />
                <MoreDetail label="Where the day’s energy came from and went">
                  <Panel
                    title="Energy flow over the day"
                    description="Daily energy into and out of the campus bus, summed from the hourly schedule. Both diagrams share one scale. The bus balances supply and use; it does not say which source fed which load."
                  >
                    <EnergySankey run={run} />
                  </Panel>
                  <Panel title="Daily energy totals" description="Where the campus’s energy came from and where it went, in total. Campus-wide sums: no source is attributed to any building.">
                    <PairTable rows={energyTotals(run)} caption="Daily energy totals, baseline against optimized" directions="neutral" />
                  </Panel>
                </MoreDetail>
              </Section>

              <Section id="energy" title="When does the campus draw on the grid?" intro={`Hour by hour for the ${view} schedule. Selected hour: ${formatHourRange(hour)}.`}>
                <EnergyOverview run={run} view={view} hour={hour} onHour={setHour} />
                <MoreDetail label="More energy detail: heatmap, ranked grid import, solar and battery, hourly table">
                  <Panel title="Hourly heatmap" description="Each quantity hour by hour, baseline above optimized. Select a column to choose the hour.">
                    <HourlyHeatmap run={run} hour={hour} onHour={setHour} />
                  </Panel>
                  <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                    <Panel title="How peaky is grid import?" description="The day’s 24 hourly grid imports, largest first. Lower and flatter means the same day with a smaller peak.">
                      <LoadDurationCurve run={run} />
                    </Panel>
                    <Panel title="Solar and battery" description="Solar that was available, used and curtailed, and how hard the battery worked.">
                      <PairTable rows={solarAndBattery(run)} caption="Solar and battery, baseline against optimized" directions="neutral" />
                    </Panel>
                  </div>
                  <div className="print:hidden">
                    <Panel title="Hourly data" description={`Every hourly value of the ${view} schedule, the table version of the charts above.`}>
                      <TwinDataTable run={run} view={view} hour={hour} onSelectHour={setHour} />
                    </Panel>
                  </div>
                </MoreDetail>
              </Section>

              <Section id="economics" title="What drives the bill?" intro="Energy charge plus demand charge is the bill; adding battery wear gives the operating cost.">
                <CostBreakdown run={run} view={view} hour={hour} onHour={setHour} />
              </Section>

              <Section id="carbon" title="Where do the emissions come from?" intro="Emissions from grid imports, using the scenario’s synthetic hourly grid carbon intensity.">
                <CarbonAnalysis run={run} view={view} hour={hour} onHour={setHour} />
              </Section>

              <Section id="resilience" title="Is critical load protected, and at what cost?" intro="How well critical load is protected, and what that costs in flexible load and EV energy.">
                <ResilienceAnalytics run={run} view={view} hour={hour} onHour={setHour} />
              </Section>
            </>
          ) : null}

          <Section id="scenarios" title="How do the five scenarios compare?" intro="The five presets side by side, each solved by the backend. Select a preset name to focus the page on it.">
            <ScenarioMatrix entries={entries} selected={presetId} onSelect={selectPreset} />
          </Section>

          {run && (
            <Section id="assumptions" title="Assumptions and warnings" intro="What these results do and do not show, and the backend’s own notes for the selected preset.">
              <Panel>
                <AssumptionsPanel run={run} />
              </Panel>
            </Section>
          )}

          {run && presetId && (
            <div className="print:hidden">
              <Section id="exports" title="Exports" intro="Download exactly what the backend returned, or print this page as a PDF report.">
                <ExportPanel presetId={presetId} run={run} matrix={matrix} matrixComplete={matrix.length === entries.length && entries.length > 0} />
              </Section>
            </div>
          )}
        </div>
      )}
    </>
  )
}
