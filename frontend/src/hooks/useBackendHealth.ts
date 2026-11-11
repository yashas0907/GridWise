import { useCallback, useEffect, useState } from 'react'
import { fetchHealth, type HealthResponse } from '../api/health'

export type HealthState =
  | { phase: 'checking' }
  | { phase: 'connected'; data: HealthResponse; checkedAt: Date }
  | { phase: 'error'; message: string; checkedAt: Date }

export function useBackendHealth() {
  const [state, setState] = useState<HealthState>({ phase: 'checking' })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchHealth(controller.signal)
      .then((data) => setState({ phase: 'connected', data, checkedAt: new Date() }))
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setState({
          phase: 'error',
          message: err instanceof Error ? err.message : 'Unknown error',
          checkedAt: new Date(),
        })
      })
    return () => controller.abort()
  }, [attempt])

  const recheck = useCallback(() => {
    setState({ phase: 'checking' })
    setAttempt((n) => n + 1)
  }, [])

  return { state, recheck }
}
