import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { ApiError } from './errors'
import type { OptimizationRunRequest, PresetId } from './types'

/** JSON with object keys sorted, so equal requests always produce the same cache key. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)),
        )
      : inner,
  )
}

export const queryKeys = {
  health: ['health'] as const,
  defaultScenario: ['scenario', 'default'] as const,
  presets: ['presets'] as const,
  preset: (id: PresetId) => ['presets', id] as const,
  run: (request: OptimizationRunRequest) => ['run', stableStringify(request)] as const,
}

const FOREVER = Number.POSITIVE_INFINITY

/** Backend liveness, re-checked every 30 seconds. Never retried: offline should show quickly. */
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: ({ signal }) => api.health(signal),
    refetchInterval: 30_000,
    staleTime: 10_000,
    retry: false,
  })
}

export function useDefaultScenario() {
  return useQuery({
    queryKey: queryKeys.defaultScenario,
    queryFn: ({ signal }) => api.defaultScenario(signal),
    staleTime: FOREVER,
  })
}

export function usePresets() {
  return useQuery({
    queryKey: queryKeys.presets,
    queryFn: ({ signal }) => api.presets(signal),
    staleTime: FOREVER,
  })
}

export function usePresetScenario(id: PresetId | null) {
  return useQuery({
    queryKey: queryKeys.preset(id ?? 'normal_day'),
    queryFn: ({ signal }) => api.preset(id as PresetId, signal),
    enabled: id !== null,
    staleTime: FOREVER,
  })
}

/**
 * Runs (or reads from cache) one optimization. The backend is deterministic, so a result
 * for an identical request never goes stale. Pass null to wait without running. The timeout
 * is not part of the cache key: it changes how long one call may take, not its result.
 */
export function useRun(request: OptimizationRunRequest | null, options: { timeoutMs?: number } = {}) {
  return useQuery({
    queryKey: queryKeys.run(request ?? {}),
    queryFn: ({ signal }) => api.run(request as OptimizationRunRequest, signal, options.timeoutMs),
    enabled: request !== null,
    staleTime: FOREVER,
    gcTime: 15 * 60_000,
    retry: false,
  })
}

/** Explicit "Run" actions. Successful results are cached under the same key as useRun. */
export function useRunMutation() {
  const client = useQueryClient()
  return useMutation<Awaited<ReturnType<typeof api.run>>, ApiError, OptimizationRunRequest>({
    mutationFn: (request) => api.run(request),
    onSuccess: (data, request) => client.setQueryData(queryKeys.run(request), data),
  })
}

/** The request for one preset. Use it everywhere so all callers share one cache entry. */
export function presetRunRequest(id: PresetId): OptimizationRunRequest {
  return { preset: id }
}

/**
 * Runs every given preset (in parallel, each cached like useRun). Used to show each preset's
 * measured outcome next to it; the backend is deterministic, so each runs at most once.
 */
export function usePresetRuns(ids: readonly PresetId[]) {
  return useQueries({
    queries: ids.map((id) => {
      const request = presetRunRequest(id)
      return {
        queryKey: queryKeys.run(request),
        queryFn: ({ signal }: { signal: AbortSignal }) => api.run(request, signal),
        staleTime: FOREVER,
        gcTime: 15 * 60_000,
        retry: false,
      }
    }),
  })
}
