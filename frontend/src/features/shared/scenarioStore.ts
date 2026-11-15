/**
 * The one selected scenario (preset, schedule, hour) shared by every workspace.
 *
 * The URL stays the source of truth when it names a scenario (links, back/forward); this store
 * remembers the last one a visitor chose, so a workspace opened without parameters, a refresh,
 * or the sidebar shows the same scenario everywhere instead of a page-specific default.
 */
import { useSyncExternalStore } from 'react'
import type { PresetId } from '../../api/types'
import type { ScheduleView } from '../../domain/resilience'

/** The scenario every workspace opens on before the visitor chooses one. */
export const DEFAULT_SCENARIO: PresetId = 'normal_day'

export interface StoredScenario {
  preset: PresetId | null
  view: ScheduleView | null
  hour: number | null
}

const KEY = 'gridwise-scenario'
const EMPTY: StoredScenario = { preset: null, view: null, hour: null }

function read(): StoredScenario {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return EMPTY
    const value = JSON.parse(raw) as Partial<StoredScenario>
    return {
      preset: typeof value.preset === 'string' ? (value.preset as PresetId) : null,
      view: value.view === 'baseline' || value.view === 'optimized' ? value.view : null,
      hour: typeof value.hour === 'number' && Number.isInteger(value.hour) && value.hour >= 0 && value.hour <= 23 ? value.hour : null,
    }
  } catch {
    return EMPTY
  }
}

let current: StoredScenario = read()
const listeners = new Set<() => void>()

export function getScenario(): StoredScenario {
  return current
}

/** Remembers the scenario on screen; listeners (the top bar, the sidebar) update. */
export function rememberScenario(next: StoredScenario) {
  if (next.preset === current.preset && next.view === current.view && next.hour === current.hour) return
  current = next
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Private windows can refuse storage; the scenario still holds for this visit.
  }
  listeners.forEach((listener) => listener())
}

/** Forgets the remembered scenario (tests, and a future "reset" control). */
export function resetScenario() {
  current = EMPTY
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useStoredScenario(): StoredScenario {
  return useSyncExternalStore(subscribe, getScenario, getScenario)
}
