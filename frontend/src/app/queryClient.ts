import { QueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/errors'

/**
 * Retry once only when the backend could not be reached at all. Validation errors,
 * infeasible scenarios and solver failures are answers, not glitches: never retry them.
 * Results are deterministic, so there is no refetch on window focus.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: (failureCount, error) => error instanceof ApiError && error.isTransient && failureCount < 1,
        refetchOnWindowFocus: false,
      },
      mutations: { retry: false },
    },
  })
}
