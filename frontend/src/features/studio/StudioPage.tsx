import { ArrowDown, Play, RotateCcw, TriangleExclamationPoint } from 'lucide-react'
import { useRef, useState } from 'react'
import { ApiError } from '../../api/errors'
import { formatClockTime } from '../../domain/format'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { cn, ErrorPanel, PRIMARY_BUTTON, SegmentedControl, Skeleton } from '../../design'
import { ConfigPanel } from './ConfigPanel'
import { StudioResults } from './StudioResults'
import {
  buildScenario,
  controlForApiPath,
  formatControl,
  SPEC_BY_KEY,
  STUDIO_BASES,
  type StudioBaseId,
  type ValidationErrors,
} from './studioModel'
import { useStudio, type StudioState } from './useStudio'
import { useStudioCopilot } from '../copilot/useStudioCopilot'

const BASE_OPTIONS = (Object.values(STUDIO_BASES) as Array<(typeof STUDIO_BASES)[StudioBaseId]>).map((base) => ({
  value: base.id,
  label: base.id === 'normal_day' ? 'A - Normal campus day' : 'Default campus day',
}))

/** The controls and results sit side by side from this width; below it they stack. */
const SIDE_BY_SIDE = '(min-width: 1280px)'

function RunBar({
  studio,
  onBaseRequest,
  onRun,
  onViewResults,
}: {
  studio: StudioState
  onBaseRequest: (id: StudioBaseId) => void
  onRun: () => void
  onViewResults: () => void
}) {
  const { changes, valid, result, upToDate, canRun, draft } = studio
  const errorCount = Object.keys(studio.errors).length
  const status = result.isFetching
    ? 'Solving on the backend. The results appear as soon as the solver finishes.'
    : !draft
      ? 'Loading the base scenario…'
      : !valid
        ? `${errorCount} ${errorCount === 1 ? 'input needs' : 'inputs need'} attention before running.`
        : upToDate
          ? result.isError
            ? 'The last run did not produce a schedule. The reason is shown with the results.'
            : 'Run complete. The results show this exact draft.'
          : studio.submission
            ? 'Your draft differs from the last run.'
            : 'Nothing has run yet. Editing never starts the optimizer.'

  return (
    <section
      aria-label="Run controls"
      className="z-20 rounded-panel lg:sticky lg:top-14 border border-line bg-surface-900/95 px-4 py-3 shadow-[0_8px_24px_rgb(0_0_0/0.35)] backdrop-blur-sm"
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-xs text-fg-subtle">Base scenario</span>
          <SegmentedControl label="Base scenario" options={BASE_OPTIONS} value={studio.baseId} onChange={onBaseRequest} />
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-xs font-medium tabular',
              changes.length > 0 ? 'bg-accent/10 text-accent' : 'bg-surface-700 text-fg-muted',
            )}
          >
            {changes.length === 0 ? 'No changes' : `${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={studio.resetAll}
            disabled={changes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-control border border-line-strong px-3 py-2 text-sm text-fg-muted transition-colors hover:text-fg disabled:opacity-40"
          >
            <RotateCcw aria-hidden size={14} />
            Reset to base
          </button>
          <button
            type="button"
            onClick={onRun}
            disabled={!canRun}
            aria-describedby="studio-run-status"
            className={PRIMARY_BUTTON}
          >
            <Play aria-hidden size={15} strokeWidth={2.5} />
            {result.isFetching ? 'Running…' : 'Run optimization'}
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p id="studio-run-status" role="status" className="text-xs text-fg-subtle">
          {status} <span className="hidden sm:inline">{STUDIO_BASES[studio.baseId].behaviour}</span>
          {studio.submission && (
            <span className="mt-0.5 block text-fg-muted tabular">
              Last run {formatClockTime(studio.submission.ranAt)} (this browser):{' '}
              {studio.submission.changes.length === 0
                ? 'the base scenario, unchanged.'
                : `${studio.submission.changes.length} changed ${studio.submission.changes.length === 1 ? 'input' : 'inputs'}.`}
            </span>
          )}
        </p>
        {studio.submission && (
          // Stacked layouts put the results under every input; this jumps straight to them.
          <button
            type="button"
            onClick={onViewResults}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-line-strong px-3 text-xs font-medium text-fg xl:hidden"
          >
            <ArrowDown aria-hidden size={14} />
            View results
          </button>
        )}
      </div>
      {changes.length > 0 && studio.baseControls && studio.draft && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Changed inputs">
          {changes.map((key) => (
            <li key={key}>
              <button
                type="button"
                onClick={() => studio.resetControl(key)}
                className="rounded-control border border-line-strong bg-surface-800 px-2 py-0.5 text-[11px] text-fg-muted hover:text-fg"
                aria-label={`${SPEC_BY_KEY[key].label}: ${formatControl(key, studio.baseControls![key])} to ${formatControl(key, studio.draft![key])}. Reset to base`}
              >
                {SPEC_BY_KEY[key].label}: {formatControl(key, studio.baseControls![key])} → {formatControl(key, studio.draft![key])}
                <span aria-hidden className="ml-1 text-fg-subtle">×</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function StudioPage() {
  const studio = useStudio()
  useStudioCopilot(studio)
  const nav = NAV_ITEMS.find((item) => item.path === '/studio')
  const [pendingBase, setPendingBase] = useState<StudioBaseId | null>(null)
  const resultsRef = useRef<HTMLElement>(null)

  /** Brings the results (and their progress) into view and moves focus there. */
  function showResults() {
    const el = resultsRef.current
    if (!el) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView?.({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
    el.focus({ preventScroll: true })
  }

  function run() {
    studio.run()
    // Side by side, the results are already next to the controls: never scroll the page there.
    // The results section already exists (empty or with the last run), so this needs no frame.
    // Scroll once the run bar has re-rendered for the run (its status grows), so the results land
    // at the top of the screen. A timer, not a frame: frames pause in background tabs.
    if (!window.matchMedia(SIDE_BY_SIDE).matches) window.setTimeout(showResults, 60)
  }

  function requestBase(id: StudioBaseId) {
    if (id === studio.baseId) return
    if (studio.changes.length === 0) studio.switchBase(id, false)
    else setPendingBase(id)
  }

  // Field errors the backend returned for the last submission, placed on their controls.
  const serverErrors: ValidationErrors = {}
  if (studio.result.error instanceof ApiError && studio.result.error.kind === 'validation') {
    for (const field of studio.result.error.fieldErrors) {
      const key = controlForApiPath(field.path)
      if (key && !serverErrors[key]) serverErrors[key] = `Backend: ${field.message}`
    }
  }

  const draftScenario =
    studio.baseScenario && studio.draft
      ? buildScenario(studio.baseScenario, studio.draft, STUDIO_BASES[studio.baseId].label, studio.changes)
      : null

  return (
    <>
      <PageHeader
        title="Optimization Studio"
        description={nav?.summary ?? ''}
      />

      <div className="space-y-4">
        <RunBar studio={studio} onBaseRequest={requestBase} onRun={run} onViewResults={showResults} />

        {pendingBase && (
          <div role="alertdialog" aria-labelledby="studio-base-title" className="rounded-panel border border-warning/40 bg-warning/5 px-5 py-4">
            <p id="studio-base-title" className="text-sm font-semibold text-fg">
              Switch to “{STUDIO_BASES[pendingBase].label}” with {studio.changes.length} changed{' '}
              {studio.changes.length === 1 ? 'input' : 'inputs'}?
            </p>
            <p className="mt-1 text-xs text-fg-muted">{STUDIO_BASES[pendingBase].behaviour}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  studio.switchBase(pendingBase, true)
                  setPendingBase(null)
                }}
                className="rounded-control border border-accent/50 px-3 py-1.5 text-xs font-medium text-fg hover:bg-accent/10"
              >
                Keep my changes
              </button>
              <button
                type="button"
                onClick={() => {
                  studio.switchBase(pendingBase, false)
                  setPendingBase(null)
                }}
                className="rounded-control border border-line-strong px-3 py-1.5 text-xs font-medium text-fg-muted hover:text-fg"
              >
                Discard my changes
              </button>
              <button
                type="button"
                onClick={() => setPendingBase(null)}
                className="rounded-control px-3 py-1.5 text-xs text-fg-subtle hover:text-fg"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {studio.linkProblems.length > 0 && (
          <div role="alert" className="flex flex-wrap items-start justify-between gap-3 rounded-panel border border-warning/40 bg-warning/5 px-5 py-3 text-sm">
            <p className="flex items-start gap-2 text-fg-muted">
              <TriangleExclamationPoint aria-hidden size={16} className="mt-0.5 shrink-0 text-warning" />
              <span>
                Part of this link could not be used and was ignored: {studio.linkProblems.join(', ')}. Everything else was restored. Nothing
                has run.
              </span>
            </p>
            <button type="button" onClick={studio.clearLinkProblems} className="text-xs text-fg-subtle hover:text-fg">
              Dismiss
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(340px,420px)_minmax(0,1fr)]">
          <div className="min-w-0">
            <h2 className="sr-only">Scenario inputs</h2>
            {studio.base.isError ? (
              <ErrorPanel error={studio.base.error} onRetry={() => void studio.base.refetch()} />
            ) : studio.draft && studio.baseControls ? (
              <ConfigPanel
                draft={studio.draft}
                base={studio.baseControls}
                changes={studio.changes}
                errors={studio.errors}
                serverErrors={serverErrors}
                onChange={studio.setControl}
                draftScenario={draftScenario}
                onApply={studio.applyControls}
              />
            ) : (
              <div className="space-y-3" aria-busy aria-label="Loading the base scenario">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-48 w-full rounded-panel" />
                ))}
              </div>
            )}
          </div>

          <section ref={resultsRef} id="studio-results" tabIndex={-1} aria-label="Results" className="min-w-0 scroll-mt-20 outline-none">
            <StudioResults
              submission={studio.submission}
              submittedControls={studio.submission?.controls ?? null}
              result={studio.result}
              baseResult={studio.baseResult}
              needsBaseRun={studio.needsBaseRun}
              upToDate={studio.upToDate}
              view={studio.view}
              hour={studio.hour}
              setView={studio.setView}
              setHour={studio.setHour}
              onAllowShedding={studio.draft && !studio.draft.loadShedding ? () => studio.setControl('loadShedding', true) : undefined}
            />
          </section>
        </div>
      </div>
    </>
  )
}
