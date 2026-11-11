import { API_BASE_URL } from '../api/health'
import { useBackendHealth } from '../hooks/useBackendHealth'

const dot = {
  checking: 'bg-amber-400 animate-pulse',
  connected: 'bg-emerald-500',
  error: 'bg-red-500',
} as const

const label = {
  checking: 'Checking…',
  connected: 'Connected',
  error: 'Disconnected',
} as const

export function BackendStatus() {
  const { state, recheck } = useBackendHealth()

  return (
    <section
      aria-labelledby="status-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-800"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="status-heading" className="text-lg font-semibold">
          System status
        </h2>
        <span
          role="status"
          className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1 text-sm font-medium dark:bg-slate-700"
        >
          <span className={`h-2.5 w-2.5 rounded-full ${dot[state.phase]}`} aria-hidden />
          Backend: {label[state.phase]}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-slate-500 dark:text-slate-400">API URL</dt>
          <dd className="font-mono break-all">{API_BASE_URL}</dd>
        </div>
        {state.phase === 'connected' && (
          <>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Service</dt>
              <dd>
                {state.data.service} v{state.data.version}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Environment</dt>
              <dd>{state.data.environment}</dd>
            </div>
            <div>
              <dt className="text-slate-500 dark:text-slate-400">Last checked</dt>
              <dd>{state.checkedAt.toLocaleTimeString()}</dd>
            </div>
          </>
        )}
      </dl>

      {state.phase === 'error' && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
        >
          {state.message}
        </p>
      )}

      <button
        type="button"
        onClick={recheck}
        disabled={state.phase === 'checking'}
        className="mt-4 rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-300"
      >
        Re-check
      </button>
    </section>
  )
}
