import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'
import { makeResilienceRun, resiliencePresets } from '../../test/resilienceFixture'

type Reply = { status: number; body: unknown } | 'network-error' | 'never'
type Handler = (url: string, init?: RequestInit) => Reply

const PAGE = { timeout: 5000 }

function backend(overrides: Partial<{ presets: Reply; run: (preset: string) => Reply }> = {}) {
  const handler: Handler = (url, init) => {
    if (url.endsWith('/api/health')) {
      return { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
    }
    if (url.endsWith('/api/energy/presets')) return overrides.presets ?? { status: 200, body: resiliencePresets }
    if (url.includes('/api/energy/presets/')) {
      const id = url.split('/').pop() ?? ''
      return { status: 200, body: makeResilienceRun(id === 'normal_day' ? 'normal' : 'outage').scenario }
    }
    if (url.endsWith('/api/optimization/run')) {
      const preset = (JSON.parse(String(init?.body ?? '{}')) as { preset?: string }).preset ?? ''
      if (overrides.run) return overrides.run(preset)
      return { status: 200, body: makeResilienceRun(preset === 'normal_day' ? 'normal' : 'outage') }
    }
    return { status: 404, body: { detail: 'Not Found' } }
  }
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const reply = handler(url, init)
    if (reply === 'network-error') throw new TypeError('Failed to fetch')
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

const scenarioGroup = () => screen.getByRole('radiogroup', { name: 'Resilience scenario' })
const results = () => screen.findByRole('heading', { name: 'Why critical load comes first' }, PAGE)

afterEach(() => vi.unstubAllGlobals())

describe('preset selection', () => {
  it('lists every preset from the API with its facts and its measured outcome', async () => {
    backend()
    renderAt('/resilience')
    await results()
    const cards = within(scenarioGroup()).getAllByRole('radio')
    expect(cards).toHaveLength(3)
    expect(cards[0].textContent).toContain('Normal test day')
    expect(cards[0].textContent).toContain('No grid outage')
    expect(cards[1].textContent).toContain('3 h grid outage, 18:00–21:00')
    expect(cards[2].textContent).toContain('Solar 30% below forecast, 10:00–13:00')
    // Outcome pills are the result of really running each preset.
    expect(await within(cards[0]).findByText('Fully served', {}, PAGE)).toBeTruthy()
    expect(await within(cards[1]).findByText('Critical load protected', {}, PAGE)).toBeTruthy()
    // The pill is labelled as a measured result, not an assigned severity.
    expect(within(cards[1]).getByText('Measured outcome, optimized')).toBeTruthy()
  })

  it('opens on the shared default scenario and honours ?preset', async () => {
    backend()
    renderAt('/resilience')
    await results()
    expect(within(scenarioGroup()).getByRole('radio', { name: /Normal test day/ }).getAttribute('aria-checked')).toBe('true')
    cleanup()
    renderAt('/resilience?preset=extended_grid_failure')
    await results()
    expect(within(scenarioGroup()).getByRole('radio', { name: /Extended test outage/ }).getAttribute('aria-checked')).toBe('true')
  })

  it('falls back safely for an unknown preset or hour in the URL', async () => {
    backend()
    renderAt('/resilience?preset=earthquake&hour=99&view=sideways')
    await results()
    expect(within(scenarioGroup()).getByRole('radio', { name: /Normal test day/ }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getAllByRole('radio', { name: 'Optimized', checked: true }).length).toBeGreaterThan(0)
  })

  it('selecting a preset fetches its scenario and its run, and updates the URL', async () => {
    const fetchMock = backend()
    const router = renderAt('/resilience?preset=evening_grid_failure')
    await results()
    fireEvent.click(within(scenarioGroup()).getByRole('radio', { name: /Normal test day/ }))
    expect(router.state.location.search).toContain('preset=normal_day')
    expect(await screen.findByText('Every critical and flexible load and the EV requirement are served all day.', {}, PAGE)).toBeTruthy()
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((url) => url.endsWith('/api/energy/presets/normal_day'))).toBe(true)
    const runBodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/api/optimization/run'))
      .map(([, init]) => (init as RequestInit).body)
    expect(runBodies).toContain('{"preset":"normal_day"}')
  })
})

describe('results from the backend', () => {
  it('shows optimized and baseline values with honest indicators', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure')
    await results()
    const overview = screen.getByRole('region', { name: 'Resilience overview' })
    expect(within(overview).getByText('All critical load is served. To protect it, 350.0 kWh of flexible load is not served.')).toBeTruthy()
    expect(within(overview).getByText('Baseline 98.8%')).toBeTruthy()
    expect(within(overview).getByLabelText('+1.2 pp, better than baseline')).toBeTruthy()
    // Flexible unserved went UP: shown as worse, not hidden.
    expect(within(overview).getByLabelText('+6.1%, worse than baseline')).toBeTruthy()
    expect(within(overview).getByText(/more stored energy is not better in itself/)).toBeTruthy()
    // Each status carries its critical share, so two different outcomes never look the same.
    expect(within(overview).getByText('100.0% critical served')).toBeTruthy()
    expect(within(overview).getByText('98.8% critical served')).toBeTruthy()
  })

  it('compares the schedules metric by metric with verdicts and trade-offs', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure')
    await results()
    const table = screen.getByRole('table', { name: 'Baseline against optimized' })
    const row = (label: string) => within(table).getByRole('rowheader', { name: new RegExp(`^${label}`) }).closest('tr') as HTMLElement
    expect(within(row('Critical energy unserved')).getByText('Better')).toBeTruthy()
    expect(within(row('Flexible energy unserved')).getByText('Worse')).toBeTruthy()
    expect(within(row('Total operating cost')).getByText('Worse')).toBeTruthy()
    expect(within(row('Battery at end of day')).getByText('No verdict')).toBeTruthy()
    expect(screen.getByText('Total energy served is the same in both schedules: the difference is which loads receive it.')).toBeTruthy()
  })

  it('switches the chart data between optimized and baseline', async () => {
    backend()
    const router = renderAt('/resilience?preset=evening_grid_failure')
    await results()
    const hourRow = (caption: string) =>
      within(screen.getByRole('table', { name: caption })).getByRole('rowheader', { name: '20:00–21:00' }).closest('tr') as HTMLElement
    // Columns: grid, critical served, flexible served, critical unserved, flexible unserved.
    expect(within(hourRow('Hourly load service, optimized schedule (kW)')).getAllByRole('cell')[3].textContent).toBe('0.0')
    fireEvent.click(screen.getAllByRole('radio', { name: 'Baseline' })[0])
    expect(router.state.location.search).toContain('view=baseline')
    expect(within(hourRow('Hourly load service, baseline schedule (kW)')).getAllByRole('cell')[3].textContent).toBe('20.0')
  })

  it('marks outage hours in the timeline, the table and the shortfall strip', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure')
    await results()
    expect(await screen.findByLabelText('19:00–20:00, grid outage', {}, PAGE)).toBeTruthy()
    expect(screen.getByLabelText('17:00–18:00, grid available')).toBeTruthy()
    const caption = 'Hourly load service, optimized schedule (kW)'
    const outageRow = within(screen.getByRole('table', { name: caption })).getByRole('rowheader', { name: '18:00–19:00' }).closest('tr') as HTMLElement
    expect(within(outageRow).getAllByRole('cell')[0].textContent).toBe('outage')
    expect(screen.getByRole('button', { name: 'Baseline, 20:00–21:00: 20.0 kW critical unserved' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Optimized, 20:00–21:00: 0.0 kW critical unserved' })).toBeTruthy()
  })

  it('inspects an hour selected from the shortfall strip', async () => {
    backend()
    const router = renderAt('/resilience?preset=evening_grid_failure&hour=3')
    await results()
    fireEvent.click(screen.getByRole('button', { name: 'Baseline, 20:00–21:00: 20.0 kW critical unserved' }))
    expect(router.state.location.search).toContain('hour=20')
    expect(screen.getByText('Grid outage this hour')).toBeTruthy()
  })

  it('shows the solver stage optima it received, and the physics check', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure')
    await results()
    const proof = screen.getByRole('heading', { name: 'Why critical load comes first' }).closest('section') as HTMLElement
    const optima = within(proof).getAllByText(/^Optimum:/).map((el) => el.parentElement?.textContent)
    expect(optima).toEqual(['Optimum: 0.0 kWh', 'Optimum: 350.0 kWh', 'Optimum: 0.0 kWh', 'Optimum: ₹31,000'])
    // The last stage is the combined cost the optimizer minimizes, broken down into the bill and the rest.
    expect(within(proof).getByText('Then the combined cost')).toBeTruthy()
    expect(within(proof).getByText(/^Made up of the total billed cost ₹28,600, battery wear/)).toBeTruthy()
    expect(within(proof).getByText('Solar and the battery can cover all critical demand during the outage.')).toBeTruthy()
  })

  it('shows the backend assumptions and warnings', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure')
    await results()
    expect(screen.getAllByText(/Test foresight text/).length).toBeGreaterThan(0)
    expect(screen.getByText('Test warning: flexible demand is curtailed.')).toBeTruthy()
    expect(screen.getByText(/GridWise is not connected to campus equipment/)).toBeTruthy()
  })
})

describe('loading, error and empty states', () => {
  it('shows skeletons while presets load', async () => {
    backend({ presets: 'never' })
    renderAt('/resilience')
    expect(await screen.findByLabelText('Loading scenarios', {}, PAGE)).toBeTruthy()
  })

  it('shows skeletons while the selected run is solving', async () => {
    backend({ run: () => 'never' })
    renderAt('/resilience?preset=evening_grid_failure')
    expect(await screen.findByLabelText('Loading results', {}, PAGE)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Why critical load comes first' })).toBeNull()
  })

  it('shows the backend explanation when a run is infeasible, and no results', async () => {
    backend({
      run: () => ({
        status: 422,
        body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage.'] } },
      }),
    })
    renderAt('/resilience?preset=evening_grid_failure')
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    expect(screen.getByText('Hour 18: grid outage.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Resilience overview' })).toBeNull()
  })

  it('explains an unreachable backend', async () => {
    backend({ presets: 'network-error' })
    renderAt('/resilience')
    expect(await screen.findByText('Backend unreachable', {}, PAGE)).toBeTruthy()
  })

  it('handles an empty preset list', async () => {
    backend({ presets: { status: 200, body: [] } })
    renderAt('/resilience')
    expect(await screen.findByText('No scenarios available', {}, PAGE)).toBeTruthy()
  })
})
