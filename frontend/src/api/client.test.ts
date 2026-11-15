import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, request } from './client'
import { API_BASE_URL, API_LABEL } from './config'
import { ApiError, normalizeErrorResponse } from './errors'
import { queryKeys, stableStringify } from './queries'

function respond(status: number, body: unknown) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return vi.fn(async () => new Response(text, { status, headers: { 'Content-Type': 'application/json' } }))
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError)
    return error as ApiError
  }
  throw new Error('expected the request to fail')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('normalizeErrorResponse (backend error shapes)', () => {
  it('maps a FastAPI validation list to field errors without the "body" prefix', () => {
    const error = normalizeErrorResponse(422, {
      detail: [
        { type: 'too_short', loc: ['body', 'scenario', 'solar_generation_kw'], msg: 'List should have at least 24 items' },
        { type: 'value_error', loc: ['body', 'weights'], msg: 'Value error, removed field' },
      ],
    })
    expect(error.kind).toBe('validation')
    expect(error.fieldErrors.map((f) => f.path)).toEqual(['scenario.solar_generation_kw', 'weights'])
    expect(error.message).toContain('2 fields are invalid')
  })

  it('recognises an infeasible scenario and keeps its diagnostics', () => {
    const error = normalizeErrorResponse(422, {
      detail: {
        code: 'optimization_infeasible',
        resilience_status: 'infeasible',
        message: 'The scenario is infeasible.',
        diagnostics: ['Hour 18: grid outage.', 'Enable load shedding.'],
      },
    })
    expect(error.kind).toBe('infeasible')
    expect(error.code).toBe('optimization_infeasible')
    expect(error.diagnostics).toHaveLength(2)
    expect(error.message).toBe('The scenario is infeasible.')
  })

  it('recognises solver failures and invalid schedules (500)', () => {
    expect(normalizeErrorResponse(500, { detail: { code: 'solver_failure', message: 'Time limit.' } }).kind).toBe(
      'solver_failure',
    )
    const invalid = normalizeErrorResponse(500, {
      detail: { code: 'schedule_validation_failed', message: 'Bad schedule.', violations: ['energy balance violated'] },
    })
    expect(invalid.kind).toBe('server')
    expect(invalid.diagnostics).toEqual(['energy balance violated'])
  })

  it('maps 404 string details and unknown errors', () => {
    const notFound = normalizeErrorResponse(404, { detail: "Unknown preset 'x'." })
    expect(notFound.kind).toBe('not_found')
    expect(notFound.message).toBe("Unknown preset 'x'.")
    expect(normalizeErrorResponse(503, null).kind).toBe('server')
    expect(normalizeErrorResponse(418, null).message).toBe('The backend responded with HTTP 418.')
  })
})

describe('request()', () => {
  it('returns parsed JSON and uses the configured base URL', async () => {
    const fetchMock = respond(200, { ok: true })
    vi.stubGlobal('fetch', fetchMock)
    await expect(request('/api/x')).resolves.toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledWith(`${API_BASE_URL}/api/x`, expect.objectContaining({ method: 'GET' }))
  })

  it('sends JSON bodies for POST', async () => {
    const fetchMock = respond(200, { ok: true })
    vi.stubGlobal('fetch', fetchMock)
    await api.run({ preset: 'normal_day' })
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"preset":"normal_day"}')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
  })

  it('turns an unreachable backend into a network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    const error = await failure(api.presets())
    expect(error.kind).toBe('network')
    expect(error.isTransient).toBe(true)
    expect(error.message).toContain(API_LABEL)
  })

  it('times out and says so', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const error = await failure(request('/api/slow', { timeoutMs: 20 }))
    expect(error.kind).toBe('timeout')
    expect(error.message).toContain('did not respond')
  })

  it('passes a caller cancellation through as an AbortError, not an ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
          }),
      ),
    )
    const controller = new AbortController()
    const pending = request('/api/x', { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('normalizes 404 and 422 responses from the server', async () => {
    vi.stubGlobal('fetch', respond(404, { detail: "Unknown preset 'nope'." }))
    expect((await failure(api.preset('normal_day'))).kind).toBe('not_found')

    vi.stubGlobal('fetch', respond(422, { detail: { code: 'optimization_infeasible', message: 'No schedule.', diagnostics: [] } }))
    expect((await failure(api.run({}))).kind).toBe('infeasible')
  })

  it('rejects a 2xx response that is not JSON instead of inventing data', async () => {
    vi.stubGlobal('fetch', respond(200, '<html>proxy error</html>'))
    expect((await failure(api.defaultScenario())).kind).toBe('invalid_response')
    vi.stubGlobal('fetch', respond(200, ''))
    expect((await failure(api.defaultScenario())).kind).toBe('invalid_response')
  })

  it('rejects a health response that does not report ok', async () => {
    vi.stubGlobal('fetch', respond(200, { status: 'degraded' }))
    expect((await failure(api.health())).kind).toBe('invalid_response')
  })
})

describe('query keys', () => {
  it('are identical for equal requests regardless of key order', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe('{"a":{"c":3,"d":2},"b":1}')
    expect(queryKeys.run({ preset: 'normal_day', weights: { energy_cost_weight: 1, carbon_price_inr_per_kg: 2 } })).toEqual(
      queryKeys.run({ weights: { carbon_price_inr_per_kg: 2, energy_cost_weight: 1 }, preset: 'normal_day' }),
    )
  })
})
