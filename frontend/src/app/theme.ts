import { useCallback, useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'gridwise-theme'

function current(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Applies a theme to the document, remembers it, and tells every subscriber. */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#110d13' : '#f5f0e8')
  try {
    localStorage.setItem(KEY, theme)
  } catch {
    // Private windows can refuse storage; the theme still applies for this visit.
  }
  listeners.forEach((listener) => listener())
}

/** The theme on screen, set before first paint by the script in index.html. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, current, () => 'light' as Theme)
  const toggle = useCallback(() => applyTheme(current() === 'dark' ? 'light' : 'dark'), [])
  return { theme, toggle }
}
