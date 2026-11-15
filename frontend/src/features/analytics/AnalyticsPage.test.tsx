import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OptimizationRunRequest, PresetSummary } from '../../api/types'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'
import { makeResilienceRun, resiliencePresets } from '../../test/resilienceFixture'

type Reply = { status: number; body: unknown } | 'never'
const PAGE = { timeout: 5000 }

const FIVE: PresetSummary[] = [
  ...resiliencePresets,
  { ...resiliencePresets[0], id: 'solar_disruption', name: 'D - Solar test day' },
  { ...resiliencePresets[1], id: 'combined_extreme_stress', name: 'E - Combined test' },
]
const NORMAL_LIKE = new Set(['normal_day', 'solar_disruption'])

function backend(onRun?: (preset: string) => Reply) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let reply: Reply = { status: 404, body: { detail: 'Not Found' } }
    if (url.endsWith('/api/health')) reply = { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
    else if (url.endsWith('/api/energy/presets')) reply = { status: 200, body: FIVE }
    else if (url.includes('/api/energy/presets/')) reply = { status: 200, body: makeResilienceRun().scenario }
    else if (url.endsWith('/api/optimization/run')) {
      const preset = (JSON.parse(String(init?.body ?? '{}')) as OptimizationRunRequest).preset ?? ''
      reply = onRun?.(preset) ?? { status: 200, body: makeResilienceRun(NORMAL_LIKE.has(preset) ? 'normal' : 'outage') }
    }
    if (reply === 'never') return new Promise<Response>(() => {})
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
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

const runBodies = (fetchMock: ReturnType<typeof backend>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => String(init?.body))
const ready = () => screen.findByRole('heading', { level: 2, name: 'What did the optimizer change?' }, PAGE)
const matrix = () => screen.findByRole('table', { name: 'Five presets, baseline and optimized' }, PAGE)

/** Pretend to be a screen of the given width class (jsdom has no layout or media queries). */
function screenWidth(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('min-width') && wide,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }))
}

// Captures downloads: the Blob handed to URL.createObjectURL, and the file name on the link.
let blobs: Blob[] = []
let names: string[] = []
beforeEach(() => {
  screenWidth(true)
  blobs = []
  names = []
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, writable: true, value: vi.fn((blob: Blob) => (blobs.push(blob), 'blob:test')) })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download)
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('data', () => {
  it('runs all five presets once on a cold cache, in A–E order, and opens on preset A', async () => {
    const fetchMock = backend()
    renderAt('/analytics')
    await ready()
    await matrix()
    expect(runBodies(fetchMock).sort()).toEqual(FIVE.map((p) => JSON.stringify({ preset: p.id })).sort())
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('normal_day')
    const order = [...document.querySelectorAll('tr[data-schedule="baseline"]')].map((row) => row.getAttribute('data-preset'))
    expect(order).toEqual(['normal_day', 'evening_grid_failure', 'extended_grid_failure', 'solar_disruption', 'combined_extreme_stress'])
  })

  it('solves nothing again after the Resilience Center has run the presets', async () => {
    const fetchMock = backend()
    const router = renderAt('/resilience')
    await screen.findByRole('heading', { name: 'Why critical load comes first' }, PAGE)
    await screen.findAllByText('Measured outcome, optimized', {}, PAGE)
    await new Promise((resolve) => setTimeout(resolve, 50))
    const before = runBodies(fetchMock).length
    expect(before).toBe(5)
    await router.navigate('/analytics')
    // Two workspaces load their code here; a cold run on a slow machine needs more than 5 s.
    await screen.findByRole('heading', { level: 2, name: 'What did the optimizer change?' }, { timeout: 15_000 })
    await matrix()
    expect(runBodies(fetchMock)).toHaveLength(before)
  }, 30_000)

  it('shows skeletons while solving and keeps waiting rows in the matrix', async () => {
    backend(() => 'never')
    renderAt('/analytics')
    expect(await screen.findByLabelText('Loading the selected preset', {}, PAGE)).toBeTruthy()
    expect((await screen.findAllByText('Solving…', {}, PAGE)).length).toBe(5)
  })

  it('shows the backend explanation for an infeasible preset and keeps the others', async () => {
    backend((preset) =>
      preset === 'normal_day'
        ? { status: 422, body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage.'] } } }
        : undefined as unknown as Reply,
    )
    renderAt('/analytics')
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    await matrix()
    expect(screen.getByText(/Unavailable: The scenario is infeasible/)).toBeTruthy()
    expect(document.querySelectorAll('tr[data-schedule="optimized"]')).toHaveLength(4)
  })
})

describe('context and navigation', () => {
  it('honours ?preset and ?view and writes changes back to the URL', async () => {
    backend()
    const router = renderAt('/analytics?preset=evening_grid_failure&view=baseline')
    await ready()
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('evening_grid_failure')
    expect(screen.getByRole('radio', { name: 'Baseline' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/Hour by hour for the baseline schedule/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'normal_day' } })
    expect(router.state.location.search).toContain('preset=normal_day')
  })

  it('leads with key findings written from the run, and keeps secondary charts one click away', async () => {
    backend()
    renderAt('/analytics')
    await ready()
    const findings = screen.getByText('Key findings').closest('section') as HTMLElement
    expect(within(findings).getByText(/^Against the rule-based baseline, the optimized plan/)).toBeTruthy()
    const more = screen.getByText(/^More energy detail/).closest('details') as HTMLDetailsElement
    expect(more.open).toBe(false)
    expect(within(more).getByText('Hourly heatmap')).toBeTruthy()
  })

  it('has one landmark per section and a navigation to each of them', async () => {
    backend()
    renderAt('/analytics')
    await ready()
    const nav = screen.getByRole('navigation', { name: 'Analytics sections' })
    const links = within(nav).getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#overview', '#energy', '#economics', '#carbon', '#resilience', '#scenarios', '#assumptions', '#exports'])
    for (const name of ['What did the optimizer change?', 'When does the campus draw on the grid?', 'What drives the bill?', 'Where do the emissions come from?', 'Is critical load protected, and at what cost?', 'How do the five scenarios compare?', 'Assumptions and warnings', 'Exports']) {
      const heading = screen.getByRole('heading', { level: 2, name })
      expect(heading.closest('section')?.getAttribute('aria-labelledby')).toBe(heading.id)
    }
  })

  it('selecting a preset in the matrix focuses the page on it', async () => {
    backend()
    const router = renderAt('/analytics')
    await matrix()
    fireEvent.click(screen.getByRole('button', { name: /Extended test outage/ }))
    expect(router.state.location.search).toContain('preset=extended_grid_failure')
  })
})

describe('honesty', () => {
  it('labels the workspace as simulated scenario analytics', async () => {
    backend()
    renderAt('/analytics')
    await ready()
    expect(screen.getByText('Scenario analytics: five simulated 24-hour presets solved by the optimizer. Not historical or measured data.')).toBeTruthy()
    expect(screen.getByText(/The hourly carbon intensities are synthetic scenario inputs/)).toBeTruthy()
    expect(screen.getByText(/no source is attributed to any building/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Not billed costs' })).toBeTruthy()
  })

  it('shows energy served with every bill, flags battery shortfalls, and keeps worse results worse', async () => {
    backend()
    renderAt('/analytics?preset=evening_grid_failure')
    await matrix()
    expect(screen.getByText(/Compare costs together with the energy served/)).toBeTruthy()
    const b = document.querySelector('tr[data-preset="evening_grid_failure"][data-schedule="optimized"]') as HTMLElement
    const cells = within(b).getAllByRole('cell').map((cell) => cell.textContent)
    expect(cells[0]).toBe('₹28,600Worse')
    expect(cells[1]).toBe('4,570 kWh')
    expect(screen.getAllByText(/Baseline ends 250.0 kWh short of its battery requirement: its bill is not like for like/).length).toBeGreaterThan(0)
    // The economics section repeats the backend's bill caveat for the selected preset.
    expect(screen.getAllByText(/part of its lower bill is energy borrowed from the battery/).length).toBeGreaterThan(0)
  })

  it('reports whether hourly sums match the backend totals', async () => {
    backend()
    renderAt('/analytics')
    await ready()
    expect(screen.getAllByText(/sum of the 24 hours/).length).toBe(4)
  })
})

describe('phones', () => {
  it('shows each preset as a card instead of a squeezed matrix', async () => {
    screenWidth(false)
    backend()
    renderAt('/analytics')
    const cards = await screen.findByRole('list', { name: 'Five presets, baseline and optimized' }, PAGE)
    expect(screen.queryByRole('table', { name: 'Five presets, baseline and optimized' })).toBeNull()
    await within(cards).findAllByRole('table', {}, PAGE)
    expect(cards.querySelectorAll(':scope > li')).toHaveLength(5)
    expect(within(cards).getByRole('table', { name: 'B - Evening test outage, baseline and optimized' })).toBeTruthy()
  })
})

describe('tables for every chart', () => {
  it('offers each chart as a table', async () => {
    backend()
    renderAt('/analytics?preset=evening_grid_failure')
    await ready()
    expect(screen.getByRole('table', { name: 'Energy charge by hour, both schedules' })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Emissions by hour, both schedules' })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Hourly load service, optimized schedule (kW)' })).toBeTruthy()
    expect(screen.getByRole('table', { name: /Hourly energy flows, optimized schedule/ })).toBeTruthy()
    expect(screen.getByRole('table', { name: 'Resilience, baseline against optimized' })).toBeTruthy()
    expect(screen.getAllByText('Worse').length).toBeGreaterThan(0)
  })
})

describe('exports', () => {
  it('downloads the hourly CSV, metric CSV, matrix CSV and raw JSON for the selected preset', async () => {
    backend()
    renderAt('/analytics?preset=evening_grid_failure')
    await matrix()
    fireEvent.click(screen.getByRole('button', { name: 'Hourly schedule (CSV)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Metric comparison (CSV)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Five-preset matrix (CSV)' }))
    fireEvent.click(screen.getByRole('button', { name: 'Raw API response (JSON)' }))
    expect(names).toEqual([
      'gridwise-evening_grid_failure-hourly-schedule.csv',
      'gridwise-evening_grid_failure-metric-comparison.csv',
      'gridwise-scenario-matrix.csv',
      'gridwise-evening_grid_failure-response.json',
    ])
    const [hourly, metrics, scenarios, json] = await Promise.all(blobs.map((blob) => blob.text()))
    const hourlyLines = hourly.replace(/^﻿/, '').trimEnd().split('\r\n')
    expect(hourlyLines).toHaveLength(49)
    expect(hourlyLines[0].startsWith('preset_id,scenario_name,schedule,hour,time_step_hours')).toBe(true)
    expect(hourlyLines.some((line) => line.includes(String(250 / 3)))).toBe(true)
    expect(hourlyLines.slice(1).every((line) => line.startsWith('evening_grid_failure,') && line.includes(',simulated,'))).toBe(true)
    expect(metrics).toContain('total_billed_cost_inr,INR,28000,28600,600,')
    expect(scenarios.trimEnd().split('\r\n')).toHaveLength(11)
    expect(JSON.parse(json)).toEqual(makeResilienceRun('outage'))
    expect(blobs[0].type).toBe('text/csv;charset=utf-8')
  })

  it('prints with the browser’s own dialog', async () => {
    backend()
    const print = vi.fn()
    vi.stubGlobal('print', print)
    renderAt('/analytics')
    await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Print / Save as PDF' }))
    expect(print).toHaveBeenCalledTimes(1)
    // The report header exists for paper only.
    expect(document.querySelector('.analytics-print-header')?.className).toContain('print:block')
  })
})
