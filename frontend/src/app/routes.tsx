import type { RouteObject } from 'react-router'
import { AppShell } from './AppShell'
import { AppLoading, NotFoundPage, RouteErrorPage } from './StatusPages'

/**
 * Every workspace is code-split: its JavaScript (and the chart library) loads on first visit.
 * Exported so tests can mount the same routes in a memory router.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    ErrorBoundary: RouteErrorPage,
    HydrateFallback: AppLoading,
    children: [
      {
        // The cinematic landing page: full screen, outside the workspace shell.
        index: true,
        lazy: async () => ({ Component: (await import('../features/landing/LandingPage')).LandingPage }),
      },
      {
        Component: AppShell,
        children: [
      {
        path: 'command',
        lazy: async () => ({
          Component: (await import('../features/command-center/CommandCenterPage')).CommandCenterPage,
        }),
      },
      {
        path: 'twin',
        lazy: async () => ({ Component: (await import('../features/twin/DigitalTwinPage')).DigitalTwinPage }),
      },
      {
        path: 'studio',
        lazy: async () => ({ Component: (await import('../features/studio/StudioPage')).StudioPage }),
      },
      {
        path: 'resilience',
        lazy: async () => ({
          Component: (await import('../features/resilience/ResilienceCenterPage')).ResilienceCenterPage,
        }),
      },
      {
        path: 'analytics',
        lazy: async () => ({ Component: (await import('../features/analytics/AnalyticsPage')).AnalyticsPage }),
      },
      {
        path: 'copilot',
        lazy: async () => ({ Component: (await import('../features/copilot/CopilotPage')).CopilotPage }),
      },
      { path: '*', Component: NotFoundPage },
        ],
      },
    ],
  },
]
