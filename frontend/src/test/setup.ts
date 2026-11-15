import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'
import { resetScenario } from '../features/shared/scenarioStore'

// jsdom has no layout engine: provide the two browser APIs the app touches.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (!('ResizeObserver' in globalThis)) {
  Object.defineProperty(globalThis, 'ResizeObserver', { value: ResizeObserverStub, writable: true })
}
if (typeof window !== 'undefined' && !window.matchMedia) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
    }),
  })
}

afterEach(() => {
  cleanup()
  // Each test starts as a first visit: no remembered scenario, theme or dismissed hints.
  localStorage.clear()
  resetScenario()
})
