/**
 * Every failure from the backend becomes one ApiError with a `kind` the UI can act on.
 *
 * Backend error shapes (see backend/app/routers and api_errors.py):
 *   422 validation      {"detail": [{"type", "loc", "msg"}, ...]}
 *   422 infeasible      {"detail": {"code": "optimization_infeasible", "message", "diagnostics", ...}}
 *   500 solver failure  {"detail": {"code": "solver_failure", "message", "solver_status"}}
 *   500 invalid result  {"detail": {"code": "schedule_validation_failed", "message", "violations"}}
 *   404                 {"detail": "Unknown preset ..."}
 */

export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'validation'
  | 'infeasible'
  | 'solver_failure'
  | 'not_found'
  | 'server'
  | 'http'
  | 'invalid_response'

export interface FieldError {
  /** Dotted path inside the request body, e.g. "scenario.solar_generation_kw.0". */
  path: string
  message: string
  type?: string
}

export class ApiError extends Error {
  readonly kind: ApiErrorKind
  readonly status: number | null
  readonly code: string | null
  readonly fieldErrors: FieldError[]
  readonly diagnostics: string[]

  constructor(options: {
    kind: ApiErrorKind
    message: string
    status?: number | null
    code?: string | null
    fieldErrors?: FieldError[]
    diagnostics?: string[]
  }) {
    super(options.message)
    this.name = 'ApiError'
    this.kind = options.kind
    this.status = options.status ?? null
    this.code = options.code ?? null
    this.fieldErrors = options.fieldErrors ?? []
    this.diagnostics = options.diagnostics ?? []
  }

  /** Worth retrying automatically: the request never reached a working backend. */
  get isTransient(): boolean {
    return this.kind === 'network' || this.kind === 'timeout'
  }
}

type Json = unknown

function isRecord(value: Json): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

function fieldErrorsFrom(detail: unknown[]): FieldError[] {
  return detail.filter(isRecord).map((item) => {
    const loc = Array.isArray(item.loc) ? item.loc : []
    const path = loc
      .filter((part, index) => !(index === 0 && part === 'body'))
      .map(String)
      .join('.')
    return {
      path,
      message: typeof item.msg === 'string' ? item.msg : 'Invalid value',
      type: typeof item.type === 'string' ? item.type : undefined,
    }
  })
}

/** Turns a non-2xx response (status + parsed JSON body, or null) into an ApiError. */
export function normalizeErrorResponse(status: number, body: Json): ApiError {
  const detail = isRecord(body) ? body.detail : undefined

  if (Array.isArray(detail)) {
    const fieldErrors = fieldErrorsFrom(detail)
    const count = fieldErrors.length
    const first = fieldErrors[0]
    return new ApiError({
      kind: 'validation',
      status,
      code: 'validation_error',
      fieldErrors,
      message:
        count === 0
          ? 'The request was rejected as invalid.'
          : `The request was rejected: ${count === 1 ? '1 field is' : `${count} fields are`} invalid` +
            (first ? ` (${first.path || 'body'}: ${first.message}).` : '.'),
    })
  }

  if (isRecord(detail)) {
    const code = typeof detail.code === 'string' ? detail.code : null
    const message = typeof detail.message === 'string' ? detail.message : `HTTP ${status}`
    if (code === 'optimization_infeasible') {
      return new ApiError({
        kind: 'infeasible', status, code, message, diagnostics: asStrings(detail.diagnostics),
      })
    }
    if (code === 'solver_failure') {
      return new ApiError({ kind: 'solver_failure', status, code, message })
    }
    return new ApiError({
      kind: status >= 500 ? 'server' : 'http',
      status,
      code,
      message,
      diagnostics: asStrings(detail.violations),
    })
  }

  const text = typeof detail === 'string' ? detail : null
  if (status === 404) {
    return new ApiError({ kind: 'not_found', status, code: 'not_found', message: text ?? 'Not found.' })
  }
  return new ApiError({
    kind: status >= 500 ? 'server' : 'http',
    status,
    message: text ?? `The backend responded with HTTP ${status}.`,
  })
}
