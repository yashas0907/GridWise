export const API_BASE_URL: string = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
).replace(/\/$/, '')

export interface HealthResponse {
  status: string
  service: string
  version: string
  environment: string
  timestamp: string
}

/** Calls GET /api/health. Throws an Error with a readable message on any failure. */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}/api/health`, { signal })
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err
    throw new Error(
      `Cannot reach the backend at ${API_BASE_URL}. Is it running, and is CORS configured for this origin?`,
    )
  }
  if (!res.ok) {
    throw new Error(`Backend responded with HTTP ${res.status} ${res.statusText}`)
  }
  const data: unknown = await res.json().catch(() => null)
  if (
    typeof data !== 'object' ||
    data === null ||
    (data as { status?: unknown }).status !== 'ok'
  ) {
    throw new Error('Backend returned an unexpected health response.')
  }
  return data as HealthResponse
}
