import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { testPresets, testScenario } from '../test/fixtures'
import { makeResilienceRun } from '../test/resilienceFixture'
import { createQueryClient } from './queryClient'
import { routes } from './routes'

type Handler = (url: string, init?: RequestInit) => { status: number; body: unknown } | 'network-error'

function stubBackend(handler: Handler) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const result = handler(url, init)
    if (result === 'network-error') throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(result.body), { status: result.status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const healthy: Handler = (url, init) => {
  if (url.endsWith('/api/health')) {
    return { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
  }
  if (url.endsWith('/api/energy/scenario')) return { status: 200, body: testScenario }
  if (url.endsWith('/api/energy/presets')) return { status: 200, body: testPresets }
  if (url.includes('/api/energy/presets/')) return { status: 200, body: makeResilienceRun().scenario }
  if (url.endsWith('/api/optimization/run')) {
    const body = JSON.parse(String(init?.body ?? '{}')) as { preset?: string }
    return { status: 200, body: makeResilienceRun(body.preset === 'normal_day' ? 'normal' : 'outage') }
  }
  return { status: 404, body: { detail: 'Not Found' } }
}

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const desktopNav = () => screen.getAllByRole('navigation', { name: 'Main' })[0]

/** Workspaces are code-split, so the first render of a page waits for its module to load. */
const PAGE = { timeout: 5000 }

afterEach(() => vi.unstubAllGlobals())

describe('routing and shell', () => {
  it.each([
    ['/', 'Command Center'],
    ['/twin', 'Digital Twin'],
    ['/studio', 'Optimization Studio'],
    ['/resilience', 'Resilience Center'],
    ['/analytics', 'Analytics'],
  ])('renders %s with its heading and marks it active', async (path, heading) => {
    stubBackend(healthy)
    renderAt(path)
    expect(await screen.findByRole('heading', { level: 1, name: heading }, PAGE)).toBeTruthy()
    const active = within(desktopNav()).getByRole('link', { name: heading })
    expect(active.getAttribute('aria-current')).toBe('page')
    const others = within(desktopNav()).getAllByRole('link').filter((link) => link !== active)
    expect(others.every((link) => link.getAttribute('aria-current') === null)).toBe(true)
  })

  it('shows Copilot as a planned, disabled entry and not as a link', async () => {
    stubBackend(healthy)
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Command Center' }, PAGE)
    const copilot = within(desktopNav()).getByText('Copilot').closest('[aria-disabled]')
    expect(copilot?.getAttribute('aria-disabled')).toBe('true')
    expect(within(desktopNav()).queryByRole('link', { name: /copilot/i })).toBeNull()
    expect(within(desktopNav()).getByText('Planned')).toBeTruthy()
  })

  it('navigates between workspaces from the sidebar', async () => {
    stubBackend(healthy)
    const router = renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Command Center' }, PAGE)
    fireEvent.click(within(desktopNav()).getByRole('link', { name: 'Resilience Center' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Resilience Center' }, PAGE)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/resilience')
  })

  it('shows a not-found page for unknown addresses', async () => {
    stubBackend(healthy)
    renderAt('/does-not-exist')
    expect(await screen.findByText('This page does not exist', {}, PAGE)).toBeTruthy()
  })
})

describe('backend connection indicator', () => {
  it('reports online from the real health response', async () => {
    stubBackend(healthy)
    renderAt('/twin')
    expect((await screen.findAllByText('Backend online')).length).toBeGreaterThan(0)
  })
  it('reports offline when the backend cannot be reached', async () => {
    stubBackend(() => 'network-error')
    renderAt('/twin')
    expect((await screen.findAllByText('Backend offline')).length).toBeGreaterThan(0)
  })
})

describe('Command Center (Phase 4.3: runs the selected preset on first load)', () => {
  it('runs preset A once on first load and shows only what the backend returned', async () => {
    const fetchMock = stubBackend(healthy)
    renderAt('/')
    await screen.findByRole('heading', { level: 1, name: 'Command Center' }, PAGE)
    expect(await screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)).toBeTruthy()
    const runs = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run'))
    expect(runs.map(([, init]) => init?.body)).toEqual(['{"preset":"normal_day"}'])
    expect(screen.getByText('₹28,000')).toBeTruthy()
    expect(screen.getAllByText('Proven optimal').length).toBeGreaterThan(0)
  })

  it('shows the infeasibility explanation from the backend instead of results', async () => {
    stubBackend((url, init) =>
      url.endsWith('/api/optimization/run')
        ? { status: 422, body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage.'] } } }
        : healthy(url, init),
    )
    renderAt('/')
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    expect(screen.getByText('Hour 18: grid outage.')).toBeTruthy()
    expect(screen.queryByText('Proven optimal')).toBeNull()
  })
})

describe('Resilience Center (Phase 4.1: replaces the Phase 4.0 placeholder)', () => {
  it('is reachable from the shell and loads the selected preset from the backend', async () => {
    stubBackend(healthy)
    renderAt('/resilience')
    // testPresets contains normal_day and extended_grid_failure; the page opens on the latter.
    const selected = await screen.findByRole('radio', { name: /Test preset C/ }, PAGE)
    expect(selected.getAttribute('aria-checked')).toBe('true')
    expect(await screen.findByRole('heading', { name: 'Why critical load comes first' }, PAGE)).toBeTruthy()
  })
})
