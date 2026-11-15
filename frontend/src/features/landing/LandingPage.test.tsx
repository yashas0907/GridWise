import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OptimizationRunResponse } from '../../api/types'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'

const live = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse
const runs: Record<string, OptimizationRunResponse> = { normal_day: live('normal_day'), extended_grid_failure: live('extended_grid_failure') }
const presets = JSON.parse(readFileSync(join(__dirname, '../../test/live/presets.json'), 'utf8'))
const PAGE = { timeout: 5000 }

function backend() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let body: unknown = { detail: 'Not Found' }
    let status = 200
    if (url.endsWith('/api/health')) body = { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' }
    else if (url.endsWith('/api/energy/presets')) body = presets
    else if (url.endsWith('/api/optimization/run')) {
      const preset = (JSON.parse(String(init?.body)) as { preset: string }).preset
      body = runs[preset] ?? live(preset)
    } else status = 404
    return new Response(JSON.stringify(body), { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
const runBodies = (f: ReturnType<typeof backend>) => f.mock.calls.filter(([u]) => String(u).endsWith('/api/optimization/run')).map(([, i]) => String(i?.body))

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

afterEach(() => vi.unstubAllGlobals())

describe('landing page', () => {
  it('opens on the story, built from two real preset runs, with a way into the platform', async () => {
    const fetchMock = backend()
    renderAt('/')
    expect(await screen.findByRole('heading', { level: 1, name: /campus energy/ }, PAGE)).toBeTruthy()
    // Results arrive from the backend runs, not from the page.
    expect(await screen.findByText('Night: the grid carries the campus', {}, PAGE)).toBeTruthy()
    expect(screen.getAllByRole('link', { name: /Enter the platform/ })[0].getAttribute('href')).toBe('/command')
    expect([...new Set(runBodies(fetchMock))].sort()).toEqual(['{"preset":"extended_grid_failure"}', '{"preset":"normal_day"}'])
  })

  it('labels everything as simulated and makes no AI or live-data claim', async () => {
    backend()
    renderAt('/')
    await screen.findByText('Night: the grid carries the campus', {}, PAGE)
    const text = document.body.textContent ?? ''
    expect(text).toMatch(/Synthetic campus data/)
    expect(text).toMatch(/No live telemetry/)
    expect(text).toMatch(/not an AI model/)
    expect(text).not.toMatch(/\bAI-powered\b|\breal-time\b|live data from/i)
  })

  it('shows the reveal results from the backend, including a result that got worse', async () => {
    backend()
    renderAt('/')
    const reveal = (await screen.findByRole('heading', { name: /A flatter grid/ }, PAGE)).closest('section')!
    const A = runs.normal_day
    const peak = (((A.optimized_metrics.peak_grid_demand_kw - A.baseline_metrics.peak_grid_demand_kw) / A.baseline_metrics.peak_grid_demand_kw) * 100).toFixed(1)
    expect(await within(reveal).findByText(`−${Math.abs(Number(peak)).toFixed(1)}%`)).toBeTruthy()
    expect(within(reveal).getByText(/Slightly higher/)).toBeTruthy()
  })

  it('offers hour controls instead of scroll scenes without wide-screen motion', async () => {
    backend()
    renderAt('/')
    await screen.findByText('Night: the grid carries the campus', {}, PAGE)
    expect(await screen.findByText('Choose an hour to see the plan.', { exact: false }, PAGE)).toBeTruthy()
    expect(screen.getAllByText('Hour shown in the story').length + screen.getAllByText('Hour shown in the outage scene').length).toBeGreaterThan(0)
  })

  it('lists all six workspaces', async () => {
    backend()
    renderAt('/')
    const platform = (await screen.findByRole('heading', { name: /Six workspaces/ }, PAGE)).closest('section')!
    for (const name of ['Command Center', 'Digital Twin', 'Optimization Studio', 'Resilience Center', 'Analytics', 'Copilot']) {
      expect(within(platform).getByRole('link', { name: new RegExp(name) })).toBeTruthy()
    }
  })

  it('sends old Command Center links to the Command Center', async () => {
    backend()
    const router = renderAt('/?preset=evening_grid_failure&hour=19')
    expect(await screen.findByRole('heading', { level: 1, name: 'Command Center' }, PAGE)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/command')
    expect(router.state.location.search).toBe('?preset=evening_grid_failure&hour=19')
  })
})
