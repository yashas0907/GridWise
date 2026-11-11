/** Where the GridWise backend lives. Set VITE_API_BASE_URL in frontend/.env to override. */
export const API_BASE_URL: string = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
).replace(/\/+$/, '')

/** Longer than the backend's 10-second solver cap, so a slow solve is not cut off early. */
export const REQUEST_TIMEOUT_MS = 15_000
