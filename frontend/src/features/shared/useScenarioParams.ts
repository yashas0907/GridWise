import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import type { PresetId, PresetSummary } from '../../api/types'
import type { ScheduleView } from '../../domain/resilience'
import { DEFAULT_SCENARIO, rememberScenario, useStoredScenario } from './scenarioStore'

/** The two schedules every workspace can show, in the order of the switch. */
export const SCHEDULE_VIEWS = [
  { value: 'optimized', label: 'With GridWise' },
  { value: 'baseline', label: 'Without GridWise' },
] as const satisfies ReadonlyArray<{ value: ScheduleView; label: string }>

/** ?view: anything other than "baseline" reads as the optimized schedule. */
export function readView(params: URLSearchParams): ScheduleView {
  return params.get('view') === 'baseline' ? 'baseline' : 'optimized'
}

/** ?hour: an integer 0-23, or the fallback when missing or invalid. */
export function readHour(params: URLSearchParams, fallback: number): number {
  const hour = Number(params.get('hour'))
  return params.has('hour') && Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : fallback
}

/**
 * The scenario context every workspace shares: `?preset=evening_grid_failure&view=baseline&hour=19`.
 * The URL decides when it names a scenario (links, back/forward); otherwise the scenario the
 * visitor last chose in any workspace is used, so all six workspaces show the same one.
 * Anything invalid falls back instead of breaking the page.
 */
export function useScenarioParams(presets: PresetSummary[] | undefined) {
  const [params, setParams] = useSearchParams()
  const stored = useStoredScenario()
  const requested = params.get('preset')
  const known = presets?.map((preset) => preset.id) ?? []
  const presetId: PresetId | null =
    presets === undefined
      ? null
      : (known.find((id) => id === requested) ??
        known.find((id) => id === stored.preset) ??
        known.find((id) => id === DEFAULT_SCENARIO) ??
        known[0] ??
        null)
  const view: ScheduleView = params.has('view') ? readView(params) : (stored.view ?? 'optimized')
  const summary = presets?.find((preset) => preset.id === presetId)
  // Without an hour in the URL: the remembered hour of this scenario, else its first outage
  // hour, else midday.
  const fallbackHour = stored.preset === presetId && stored.hour !== null ? stored.hour : (summary?.outage_hours[0] ?? 12)
  const hour = readHour(params, fallbackHour)

  useEffect(() => {
    if (presetId) rememberScenario({ preset: presetId, view, hour })
  }, [presetId, view, hour])

  function update(changes: Record<string, string | null>, replace: boolean) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) next.delete(key)
          else next.set(key, value)
        }
        return next
      },
      { replace },
    )
  }

  /** The same context as a query string, for links into the other workspace. */
  const search = presetId ? `?${new URLSearchParams({ preset: presetId, view, hour: String(hour) }).toString()}` : ''

  return {
    presetId,
    view,
    hour,
    search,
    selectPreset: (id: PresetId) => update({ preset: id, hour: null }, false),
    setView: (value: ScheduleView) => update({ view: value }, true),
    setHour: (value: number) => update({ hour: String(value) }, true),
  }
}
