import { API_BASE_URL, API_LABEL, REQUEST_TIMEOUT_MS } from './config'
import { ApiError, normalizeErrorResponse } from './errors'
import type {
  CampusScenario,
  HealthResponse,
  OptimizationRunRequest,
  OptimizationRunResponse,
  PresetId,
  PresetSummary,
} from './types'

interface RequestOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}

/**
 * The single place that talks to the backend. It applies the base URL and the timeout, and
 * turns every failure into an ApiError. A caller's own AbortSignal (e.g. TanStack Query
 * cancelling a request) is passed through as a plain AbortError, not an ApiError.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, signal, timeoutMs = REQUEST_TIMEOUT_MS } = options
  const url = `${API_BASE_URL}${path}`
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = () => controller.abort()
  signal?.addEventListener('abort', forwardAbort, { once: true })

  let response: Response
  let text: string
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    text = await response.text()
  } catch (error) {
    if (timedOut) {
      throw new ApiError({
        kind: 'timeout',
        message: `The backend did not respond within ${Math.round(timeoutMs / 1000)} seconds.`,
      })
    }
    if (signal?.aborted && isAbortError(error)) throw error
    throw new ApiError({
      kind: 'network',
      message: `Cannot reach the GridWise backend at ${API_LABEL}. Check that it is running and that CORS allows this origin.`,
    })
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', forwardAbort)
  }

  let parsed: unknown = null
  let parseFailed = false
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parseFailed = true
    }
  }

  if (!response.ok) throw normalizeErrorResponse(response.status, parsed)
  if (parseFailed || parsed === null) {
    throw new ApiError({
      kind: 'invalid_response',
      status: response.status,
      message: `The backend returned a response that is not valid JSON (${method} ${path}).`,
    })
  }
  return parsed as T
}

async function health(signal?: AbortSignal): Promise<HealthResponse> {
  const data = await request<Partial<HealthResponse>>('/api/health', { signal })
  if (data.status !== 'ok') {
    throw new ApiError({ kind: 'invalid_response', message: 'The backend health check did not report "ok".' })
  }
  return data as HealthResponse
}

export const api = {
  health,
  defaultScenario: (signal?: AbortSignal) =>
    request<CampusScenario>('/api/energy/scenario', { signal }),
  presets: (signal?: AbortSignal) => request<PresetSummary[]>('/api/energy/presets', { signal }),
  preset: (id: PresetId, signal?: AbortSignal) =>
    request<CampusScenario>(`/api/energy/presets/${encodeURIComponent(id)}`, { signal }),
  /** `timeoutMs` overrides the global timeout for one call (the Studio allows longer solves). */
  run: (body: OptimizationRunRequest, signal?: AbortSignal, timeoutMs?: number) =>
    request<OptimizationRunResponse>('/api/optimization/run', { method: 'POST', body, signal, timeoutMs }),
}
