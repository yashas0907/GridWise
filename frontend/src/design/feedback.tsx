import { RotateCcw, TriangleExclamationPoint, WifiOff } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError, type ApiErrorKind } from '../api/errors'
import { cn } from './cn'

/** Placeholder for content that is loading. Purely visual; pair it with an aria-busy region. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-control bg-surface-700/70', className)} />
}

interface EmptyStateProps {
  icon?: ReactNode
  title: string
  description?: ReactNode
  action?: ReactNode
  className?: string
}

/** An empty area is an invitation to act: say what goes here and how to fill it. */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-start gap-2 py-6', className)}>
      {icon && <div className="text-fg-subtle">{icon}</div>}
      <p className="text-sm font-medium text-fg">{title}</p>
      {description && <p className="max-w-md text-sm text-fg-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

const ERROR_TITLE: Record<ApiErrorKind, string> = {
  network: 'Backend unreachable',
  timeout: 'Request timed out',
  validation: 'Invalid request',
  infeasible: 'No feasible schedule',
  solver_failure: 'Solver failed',
  not_found: 'Not found',
  server: 'Backend error',
  http: 'Request failed',
  invalid_response: 'Unexpected response',
}

interface ErrorPanelProps {
  error: unknown
  onRetry?: () => void
  className?: string
}

/** Explains what failed and what to do; shows backend diagnostics and field errors verbatim. */
export function ErrorPanel({ error, onRetry, className }: ErrorPanelProps) {
  const apiError = error instanceof ApiError ? error : null
  const title = apiError ? ERROR_TITLE[apiError.kind] : 'Something went wrong'
  const message = error instanceof Error ? error.message : 'An unknown error occurred.'
  const Icon = apiError?.kind === 'network' ? WifiOff : TriangleExclamationPoint

  return (
    <div
      role="alert"
      className={cn('rounded-panel border border-danger/30 bg-danger/[0.06] p-4', className)}
    >
      <div className="flex items-start gap-3">
        <Icon aria-hidden size={18} className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-fg">{title}</p>
          <p className="mt-1 text-sm text-fg-muted">{message}</p>
          {apiError && apiError.fieldErrors.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {apiError.fieldErrors.map((field) => (
                <li key={`${field.path}:${field.message}`} className="text-fg-muted">
                  <code className="font-mono text-xs text-fg">{field.path || 'body'}</code> {field.message}
                </li>
              ))}
            </ul>
          )}
          {apiError && apiError.diagnostics.length > 0 && (
            <ul className="mt-3 list-disc space-y-1 pl-4 text-sm text-fg-muted">
              {apiError.diagnostics.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1.5 rounded-control border border-line-strong px-2.5 py-1 text-sm text-fg hover:bg-surface-700"
            >
              <RotateCcw aria-hidden size={14} />
              Try again
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
