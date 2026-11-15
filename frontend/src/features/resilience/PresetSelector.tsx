import { useEffect, useRef, type KeyboardEvent } from 'react'
import type { OptimizationRunResponse, PresetId, PresetSummary } from '../../api/types'
import { cn, ResilienceStatusPill, Skeleton, StatusPill } from '../../design'
import { presetFacts, splitPresetName } from '../../domain/resilience'
import { formatPercent } from '../../domain/format'

interface PresetOutcome {
  data?: OptimizationRunResponse
  isError: boolean
}

interface PresetSelectorProps {
  presets: PresetSummary[]
  outcomes: PresetOutcome[]
  selected: PresetId
  onSelect: (id: PresetId) => void
}

/**
 * The five backend presets as one radio group. Facts come from the preset summary; the outcome
 * pill is the measured result of actually running that preset, never a label we assign.
 */
export function PresetSelector({ presets, outcomes, selected, onSelect }: PresetSelectorProps) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const selectedIndex = Math.max(0, presets.findIndex((preset) => preset.id === selected))
  const row = useRef<HTMLDivElement>(null)

  // Phones show the presets as a swipeable row: keep the selected one in view, sideways only,
  // so the page itself never scrolls.
  useEffect(() => {
    const container = row.current
    const card = refs.current[selectedIndex]
    if (!container || !card || container.scrollWidth <= container.clientWidth) return
    const left = card.offsetLeft - container.offsetLeft - 16
    const right = left + card.offsetWidth + 32
    if (left < container.scrollLeft || right > container.scrollLeft + container.clientWidth) container.scrollLeft = Math.max(0, left)
  }, [selectedIndex])

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const next = (index + step + presets.length) % presets.length
    onSelect(presets[next].id)
    refs.current[next]?.focus()
  }

  return (
    <div
      ref={row}
      role="radiogroup"
      aria-label="Resilience scenario"
      // Phones: one swipeable row, so the outage sequence stays near the top of the page.
      className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-3 xl:grid-cols-5"
    >
      {presets.map((preset, index) => {
        const isSelected = index === selectedIndex
        const { letter, title } = splitPresetName(preset.name)
        const facts = presetFacts(preset)
        const outcome = outcomes[index]
        return (
          <button
            key={preset.id}
            ref={(element) => {
              refs.current[index] = element
            }}
            type="button"
            role="radio"
            aria-checked={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => onSelect(preset.id)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              'group flex w-[72vw] max-w-[280px] shrink-0 snap-start flex-col gap-2 rounded-panel border p-4 text-left transition-colors duration-150 sm:w-auto sm:max-w-none sm:min-w-0',
              isSelected
                ? 'border-accent/60 bg-surface-800 shadow-[inset_0_0_0_1px_rgb(34_211_238/0.25)]'
                : 'border-line bg-surface-900 hover:border-line-strong hover:bg-surface-800/60',
            )}
          >
            <span className="flex items-start gap-2.5">
              {letter && (
                <span
                  aria-hidden
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-control text-xs font-semibold',
                    isSelected ? 'bg-accent text-ink-950' : 'bg-surface-700 text-fg-muted',
                  )}
                >
                  {letter}
                </span>
              )}
              <span className="text-sm font-semibold leading-snug text-fg">{title}</span>
            </span>
            <span className="space-y-0.5 text-xs leading-relaxed">
              <span className={cn('block', preset.outage_hours.length > 0 ? 'text-danger' : 'text-fg-muted')}>
                {facts.outage}
              </span>
              <span className={cn('block', facts.solar === 'Solar as forecast' ? 'text-fg-muted' : 'text-warning')}>
                {facts.solar}
              </span>
            </span>
            <span className="mt-auto pt-1">
              <span className="mb-1 block text-[11px] text-fg-subtle">Measured outcome, optimized</span>
              {outcome?.data ? (
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <ResilienceStatusPill status={outcome.data.resilience.optimized.resilience_status} />
                  <span className="text-[11px] text-fg-muted tabular">
                    {formatPercent(outcome.data.resilience.optimized.critical_load_served_percentage)} critical served
                  </span>
                </span>
              ) : outcome?.isError ? (
                <StatusPill tone="neutral">Outcome unavailable</StatusPill>
              ) : (
                <Skeleton className="h-5 w-32 rounded-full" />
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
