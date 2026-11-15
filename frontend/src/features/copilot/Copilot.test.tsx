/**
 * The Copilot in the app: the workspace, the Explain panel from other workspaces, context
 * inheritance, and that it never sends an optimization request of its own. The backend is
 * stubbed with responses captured from the live API.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CampusScenario, OptimizationRunResponse } from '../../api/types'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'

const LIVE = join(__dirname, '../../test/live')
const load = <T,>(name: string) => JSON.parse(readFileSync(join(LIVE, `${name}.json`), 'utf8')) as T
const presets = load<unknown[]>('presets')
const runs: Record<string, OptimizationRunResponse> = Object.fromEntries(
  ['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'combined_extreme_stress'].map((id) => [id, load<OptimizationRunResponse>(id)]),
)
const PAGE = { timeout: 5000 }

function backend() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let body: unknown = { detail: 'Not Found' }
    let status = 200
    if (url.endsWith('/api/health')) body = { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' }
    else if (url.endsWith('/api/energy/presets')) body = presets
    else if (url.includes('/api/energy/presets/')) body = runs[url.split('/').pop() ?? '']?.scenario
    else if (url.endsWith('/api/energy/scenario')) body = { ...runs.normal_day.scenario, name: 'Default campus day' }
    else if (url.endsWith('/api/optimization/run')) {
      const request = JSON.parse(String(init?.body ?? '{}')) as { preset?: string; scenario?: CampusScenario }
      // A custom run echoes its scenario, as the backend does.
      body = request.scenario ? { ...runs.normal_day, scenario: request.scenario, scenario_name: request.scenario.name } : runs[request.preset ?? '']
    } else status = 404
    if (body === undefined) status = 404
    return new Response(JSON.stringify(body), { status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const runBodies = (fetchMock: ReturnType<typeof backend>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => String(init?.body))

function renderAt(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return router
}

const explainButton = () => screen.getByRole('button', { name: 'Explain this view' })
async function openPanel() {
  const button = explainButton()
  await vi.waitFor(() => expect(button.hasAttribute('disabled')).toBe(false), PAGE)
  button.focus()
  fireEvent.click(button)
  return screen.getByRole('dialog')
}

afterEach(() => vi.unstubAllGlobals())

describe('Copilot workspace', () => {
  it('answers a suggested question from the cached preset run, with evidence, and no extra request', async () => {
    const fetchMock = backend()
    renderAt('/copilot')
    expect(await screen.findByRole('heading', { level: 1, name: 'Copilot' }, PAGE)).toBeTruthy()
    expect(screen.getAllByText('Rule-based explanation engine · Not an AI model').length).toBeGreaterThan(0)
    await screen.findByText('Preset: A - Normal campus day', {}, PAGE)

    const suggestions = screen.getByRole('complementary', { name: 'Suggested questions and evidence' })
    fireEvent.click(within(suggestions).getByRole('button', { name: 'Why did the bill change?' }))

    const conversation = screen.getByRole('list', { name: 'Conversation' })
    expect(within(conversation).getByRole('heading', { name: 'Why the bill decreased' })).toBeTruthy()
    expect(within(conversation).getByText(/A - Normal campus day · optimized schedule/)).toBeTruthy()
    // The evidence names the backend fields, and the values are the backend's.
    expect(within(conversation).getAllByText('optimized_metrics.total_billed_cost_inr').length).toBeGreaterThan(0)
    expect(within(conversation).getAllByText('₹61,296').length).toBeGreaterThan(0)
    // Short answer first: the calculation and the evidence sit in one closed "Show working".
    const working = within(conversation).getByText(/^Show working:/).closest('details') as HTMLDetailsElement
    expect(working.open).toBe(false)
    expect(within(working).getByRole('region', { name: 'How it is calculated' })).toBeTruthy()
    expect(runBodies(fetchMock)).toEqual(['{"preset":"normal_day"}'])
  })

  it('declines a question about live data instead of answering it', async () => {
    backend()
    renderAt('/copilot?preset=evening_grid_failure')
    await screen.findByText('Preset: B - Evening grid failure', {}, PAGE)
    fireEvent.change(screen.getByLabelText('Ask about this simulated day'), { target: { value: 'What is the live battery level right now?' } })
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }))
    const conversation = screen.getByRole('list', { name: 'Conversation' })
    expect(within(conversation).getByText('Not in the simulation')).toBeTruthy()
    expect(within(conversation).getAllByText(/has no live data, telemetry or sensor readings/).length).toBeGreaterThan(0)
  })

  it('offers what-if changes as Studio links that never run by themselves', async () => {
    const fetchMock = backend()
    const router = renderAt('/copilot?preset=evening_grid_failure')
    await screen.findByText('Preset: B - Evening grid failure', {}, PAGE)
    fireEvent.click(screen.getAllByRole('button', { name: 'What happens when battery capacity changes?' })[0])
    const link = screen.getByRole('link', { name: /try battery capacity .* in the Studio/ })
    expect(link.getAttribute('href')).toMatch(/^\/studio\?c=/)
    const before = runBodies(fetchMock).length
    fireEvent.click(link)
    expect(await screen.findByRole('heading', { level: 1, name: 'Optimization Studio' }, PAGE)).toBeTruthy()
    expect(router.state.location.pathname).toBe('/studio')
    await screen.findByLabelText('Battery capacity', {}, PAGE)
    expect(runBodies(fetchMock).length).toBe(before)
  })
})

describe('Explain panel', () => {
  it('explains exactly the preset, schedule and hour of the Digital Twin, and manages focus', async () => {
    const fetchMock = backend()
    renderAt('/twin?preset=evening_grid_failure&view=baseline&hour=19')
    await screen.findByRole('heading', { level: 1, name: 'Digital Twin' }, PAGE)
    const dialog = await openPanel()
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(within(dialog).getByRole('heading', { name: 'Explain Digital Twin' })).toBeTruthy()
    expect(within(dialog).getByText('Preset: B - Evening grid failure')).toBeTruthy()
    expect(within(dialog).getByText('Baseline (rule-based)')).toBeTruthy()
    expect(within(dialog).getByText('19:00–20:00, grid outage')).toBeTruthy()
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Ask about this simulated day'))

    fireEvent.click(within(dialog).getByRole('button', { name: 'What happens during 19:00?' }))
    expect(within(dialog).getByText('B - Evening grid failure · baseline schedule · 19:00–20:00')).toBeTruthy()
    expect(runBodies(fetchMock)).toEqual(['{"preset":"evening_grid_failure"}'])

    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(explainButton())
  })

  it('keeps earlier answers and marks them when the context changes', async () => {
    backend()
    const router = renderAt('/resilience?preset=evening_grid_failure&hour=18')
    await screen.findByRole('heading', { level: 1, name: 'Resilience Center' }, PAGE)
    let dialog = await openPanel()
    fireEvent.click(within(dialog).getAllByRole('button', { name: /Why did the battery charge or discharge at 18:00\?/ })[0])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close the explanation panel' }))

    await act(() => router.navigate('/resilience?preset=evening_grid_failure&hour=20'))
    dialog = await openPanel()
    expect(within(dialog).getByText('20:00–21:00, grid outage')).toBeTruthy()
    const earlier = within(dialog).getByText(/Earlier context/)
    expect(earlier).toBeTruthy()
    expect(within(dialog).getByText('B - Evening grid failure · optimized schedule · 18:00–19:00')).toBeTruthy()
  })

  it('is not available for an unsubmitted Studio draft, and explains the submitted run', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await screen.findByLabelText('Battery capacity', {}, PAGE)
    expect(explainButton().hasAttribute('disabled')).toBe(true)
    const capacity = screen.getByLabelText('Battery capacity')
    fireEvent.change(capacity, { target: { value: '1200' } })
    fireEvent.keyDown(capacity, { key: 'Enter' })
    // Still a draft: nothing to explain, nothing sent.
    expect(explainButton().hasAttribute('disabled')).toBe(true)
    expect(runBodies(fetchMock)).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: 'Run optimization' }))
    const dialog = await openPanel()
    expect(within(dialog).getByText(/Custom scenario on A - Normal campus day, submitted in the Studio/)).toBeTruthy()
    const before = runBodies(fetchMock).length
    fireEvent.click(within(dialog).getByRole('button', { name: 'Summarize the current scenario in simple language.' }))
    expect(within(dialog).getAllByText(/\(Studio run\)/).length).toBeGreaterThan(0)
    const links = within(dialog).getAllByRole('link').map((link) => link.getAttribute('href') ?? '')
    expect(links.some((href) => href.includes('preset='))).toBe(false)
    expect(runBodies(fetchMock).length).toBe(before)
  })
})
