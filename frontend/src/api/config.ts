/**
 * Where the GridWise backend lives. Empty (the default) means same origin: requests go to a
 * relative `/api/...`, which Nginx proxies in production and the Vite dev server proxies in
 * development. Set VITE_API_BASE_URL only to point at a backend on another origin.
 */
export const API_BASE_URL: string = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')

/** Human-readable backend location for status messages. */
export const API_LABEL: string = API_BASE_URL || 'this site (/api)'

/** Longer than the backend's 10-second solver cap, so a slow solve is not cut off early. */
export const REQUEST_TIMEOUT_MS = 15_000

/**
 * Optimization Studio runs only: a user-built scenario can need the solver's full 10-second
 * limit, and the backend may solve a second time after relaxing the end-of-day battery floor.
 */
export const STUDIO_RUN_TIMEOUT_MS = 25_000
