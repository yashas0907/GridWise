import { API_BASE_URL } from '../api/config'
import { useHealth } from '../api/queries'
import { cn } from '../design'

type Phase = 'checking' | 'online' | 'offline'

/** Live backend status from GET /api/health, re-checked every 30 seconds. */
export function ConnectionIndicator({ compact = false }: { compact?: boolean }) {
  const health = useHealth()
  const phase: Phase = health.isPending ? 'checking' : health.isError ? 'offline' : 'online'
  const label = { checking: 'Connecting…', online: 'Backend online', offline: 'Backend offline' }[phase]
  const detail =
    phase === 'online' && health.data
      ? `${health.data.service} ${health.data.version} at ${API_BASE_URL}`
      : phase === 'offline'
        ? `${API_BASE_URL} is not responding. Start the backend, then wait for the next check.`
        : `Checking ${API_BASE_URL}`

  return (
    <span
      role="status"
      title={detail}
      className={cn(
        'inline-flex items-center gap-2 rounded-full border border-line px-2.5 py-1 text-xs',
        phase === 'offline' ? 'text-danger' : 'text-fg-muted',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-full',
          phase === 'online' && 'bg-emerald',
          phase === 'offline' && 'bg-danger',
          phase === 'checking' && 'animate-pulse bg-fg-subtle',
        )}
      />
      <span className={compact ? 'sr-only' : undefined}>{label}</span>
      {compact && <span className="sr-only">{detail}</span>}
    </span>
  )
}
