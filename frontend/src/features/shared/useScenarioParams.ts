import { useSearchParams } from 'react-router'
import type { PresetId, PresetSummary } from '../../api/types'
import type { ScheduleView } from '../../domain/resilience'

/** The two schedules every workspace can show, in the order of the switch. */
export const SCHEDULE_VIEWS = [
  { value: 'optimized', label: 'Optimized' },
  { value: 'baseline', label: 'Baseline' },
] as const satisfies ReadonlyArray<{ value: ScheduleView; label: string }>

/**
 * The scenario context the Command Center, Digital Twin and Resilience Center keep in the
 * URL: `?preset=evening_grid_failure&view=baseline&hour=19`. The same address opens the same
 * preset, schedule and hour in any of them, and anything invalid falls back instead of
 * breaking the page.
 */
export function useScenarioParams(presets: PresetSummary[] | undefined, defaultPreset: PresetId) {
  const [params, setParams] = useSearchParams()
  const requested = params.get('preset')
  const known = presets?.map((preset) => preset.id) ?? []
  const presetId: PresetId | null =
    presets === undefined
      ? null
      : (known.find((id) => id === requested) ?? known.find((id) => id === defaultPreset) ?? known[0] ?? null)
  const view: ScheduleView = params.get('view') === 'baseline' ? 'baseline' : 'optimized'
  const hourParam = Number(params.get('hour'))
  const summary = presets?.find((preset) => preset.id === presetId)
  // Without an hour in the URL, open on the first outage hour, or midday when there is none.
  const defaultHour = summary?.outage_hours[0] ?? 12
  const hour =
    params.has('hour') && Number.isInteger(hourParam) && hourParam >= 0 && hourParam <= 23 ? hourParam : defaultHour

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
