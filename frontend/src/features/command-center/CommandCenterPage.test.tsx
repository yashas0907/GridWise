import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'
import { makeResilienceRun, resiliencePresets } from '../../test/resilienceFixture'

type Reply = { status: number; body: unknown } | 'network-error' | 'never'
const PAGE = { timeout: 5000 }

function backend(overrides: Partial<{ presets: Reply; run: (preset: string) => Reply }> = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let reply: Reply = { status: 404, body: { detail: 'Not Found' } }
    if (url.endsWith('/api/health')) {
      reply = { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
    } else if (url.endsWith('/api/energy/presets')) {
      reply = overrides.presets ?? { status: 200, body: resiliencePresets }
    } else if (url.endsWith('/api/optimization/run')) {
      const preset = (JSON.parse(String(init?.body ?? '{}')) as { preset?: string }).preset ?? ''
      reply = overrides.run ? overrides.run(preset) : { status: 200, body: makeResilienceRun(preset === 'normal_day' ? 'normal' : 'outage') }
    }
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

const dashboard = () => screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)
const tile = (label: string) => screen.getByText(label, { selector: 'span' }).closest('.flex-col') as HTMLElement
const runBodies = (fetchMock: ReturnType<typeof backend>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => init?.body)

afterEach(() => vi.unstubAllGlobals())

describe('first load', () => {
  it('runs preset A automatically, once, and needs no separate scenario request', async () => {
    const fetchMock = backend()
    renderAt('/command')
    await dashboard()
    expect(runBodies(fetchMock)).toEqual(['{"preset":"normal_day"}'])
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((url) => url.endsWith('/api/energy/scenario'))).toBe(false)
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('normal_day')
    expect(screen.queryByRole('button', { name: /Run optimization/ })).toBeNull()
  })

  it('shows skeletons, never numbers, while the run is solving', async () => {
    backend({ run: () => 'never' })
    renderAt('/command')
    expect(await screen.findByLabelText('Loading the dashboard', {}, PAGE)).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Energy performance indicators' })).toBeNull()
    expect(screen.queryByText('₹28,000')).toBeNull()
  })

  it('shows the backend explanation for an infeasible run, and no KPIs', async () => {
    backend({
      run: () => ({
        status: 422,
        body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage.'] } },
      }),
    })
    renderAt('/command')
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    expect(screen.getByText('Hour 18: grid outage.')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Energy performance indicators' })).toBeNull()
    // The scenario controls stay usable, so another preset can be chosen.
    expect(screen.getByLabelText('Scenario')).toBeTruthy()
  })

  it('explains an unreachable backend', async () => {
    backend({ presets: 'network-error' })
    renderAt('/command')
    expect(await screen.findByText('Backend unreachable', {}, PAGE)).toBeTruthy()
  })

  it('handles an empty preset list', async () => {
    backend({ presets: { status: 200, body: [] } })
    renderAt('/command')
    expect(await screen.findByText('No scenarios available', {}, PAGE)).toBeTruthy()
  })
})

describe('operations status', () => {
  it('reports solver, validation, data disclosure and when this browser received the result', async () => {
    backend()
    renderAt('/command')
    await dashboard()
    const status = screen.getByRole('region', { name: 'Operations status' })
    expect(within(status).getByText('Best plan (proven)')).toBeTruthy()
    expect(within(status).getByText('Passed 1 check')).toBeTruthy()
    expect(within(status).getByText('Simulated example data')).toBeTruthy()
    expect(within(status).getByText(/^\d\d:\d\d:\d\d/)).toBeTruthy()
    expect(within(status).getByText(/took 135 ms to plan/)).toBeTruthy()
    expect(within(status).getByText('Backend online')).toBeTruthy()
  })

  it('never calls an unproven result optimal', async () => {
    backend({
      run: () => {
        const run = makeResilienceRun('normal')
        return { status: 200, body: { ...run, solver: { ...run.solver, proven_optimal: false } } }
      },
    })
    renderAt('/command')
    await dashboard()
    const status = screen.getByRole('region', { name: 'Operations status' })
    expect(within(status).getByText('Optimal, not proven')).toBeTruthy()
    expect(within(status).queryByText('Best plan (proven)')).toBeNull()
  })
})

describe('performance KPIs', () => {
  it('shows backend values with honest deltas, and solver noise as "Same"', async () => {
    backend()
    renderAt('/command')
    await dashboard()
    expect(within(tile('Electricity bill')).getByText('₹28,000')).toBeTruthy()
    expect(within(tile('Electricity bill')).getByLabelText('−3.4%, better than without GridWise')).toBeTruthy()
    expect(within(tile('Electricity bill')).getByText('Without GridWise: ₹29,000')).toBeTruthy()
    // 300 kW -> 299.999999 kW: the backend says "improved"; the dashboard says "Same".
    const peak = tile('Peak grid use')
    expect(within(peak).getByText('300.0')).toBeTruthy()
    expect(within(peak).getByLabelText('Same as without GridWise')).toBeTruthy()
    expect(within(peak).queryByLabelText(/better than without GridWise/)).toBeNull()
    expect(within(tile('Powered by solar')).getByText('30.0%')).toBeTruthy()
    expect(within(tile('Battery use')).getByText('Same as without GridWise')).toBeTruthy()
    expect(screen.queryByText(/renewable/i)).toBeNull()
  })

  it('shows unfavourable results in red, solar share in points, cycles without a verdict, and the battery note', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure')
    await dashboard()
    const bill = tile('Electricity bill')
    expect(within(bill).getByLabelText('+2.1%, worse than without GridWise')).toBeTruthy()
    expect(
      within(bill).getByText(
        'Without GridWise, the battery ends the day 250.0 kWh emptier than it must, so part of that lower bill is battery energy borrowed and not replaced.',
      ),
    ).toBeTruthy()
    expect(within(tile('Carbon emissions')).getByLabelText('+2.5%, worse than without GridWise')).toBeTruthy()
    expect(within(tile('Peak grid use')).getByLabelText('−5.6%, better than without GridWise')).toBeTruthy()
    expect(within(tile('Powered by solar')).getByLabelText('−1.0 pts, worse than without GridWise')).toBeTruthy()
    const cycles = tile('Battery use')
    expect(within(cycles).getByText('+0.25 cycles (neither good nor bad)')).toBeTruthy()
    expect(within(cycles).queryByLabelText(/(better|worse) than baseline/)).toBeNull()
  })
})

describe('Digital Twin hero', () => {
  it('draws the selected hour of the selected schedule and links to the full twin in context', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure&hour=19')
    await dashboard()
    const hero = screen.getByRole('region', { name: 'Digital Twin preview' })
    expect(within(hero).getByRole('group', { name: 'Campus energy flows, 19:00–20:00, with GridWise' })).toBeTruthy()
    expect(within(hero).getByText('Blackout this hour')).toBeTruthy()
    expect(within(hero).getByRole('link', { name: 'Open in Digital Twin' }).getAttribute('href')).toBe(
      '/twin?preset=evening_grid_failure&view=optimized&hour=19',
    )
  })

  it('opens the clicked node in the twin without solving again', async () => {
    const fetchMock = backend()
    const router = renderAt('/command?preset=evening_grid_failure&hour=18')
    await dashboard()
    fireEvent.click(within(screen.getByRole('region', { name: 'Digital Twin preview' })).getByRole('button', { name: /^Grid:/ }))
    // /twin is a lazy route: the navigation completes once its module has loaded.
    expect(await screen.findByRole('table', { name: 'Grid, 18:00–19:00, with and without GridWise' }, { timeout: 15_000 })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/twin')
    expect(router.state.location.search).toBe('?preset=evening_grid_failure&view=optimized&hour=18&node=grid')
    // The twin reads the same cached result.
    expect(runBodies(fetchMock)).toEqual(['{"preset":"evening_grid_failure"}'])
  }, 30_000)

  it('moves the hour with playback controls shared with the twin', async () => {
    backend()
    const router = renderAt('/command?preset=evening_grid_failure&hour=18')
    await dashboard()
    fireEvent.change(screen.getByLabelText('Hour shown in the twin'), { target: { value: '20' } })
    expect(new URLSearchParams(router.state.location.search).get('hour')).toBe('20')
    expect(screen.getByRole('group', { name: 'Campus energy flows, 20:00–21:00, with GridWise' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play through the day' })).toBeTruthy()
  })
})

describe('schedule and scenario switching', () => {
  it('switches every section to the baseline schedule and keeps it in the URL', async () => {
    backend()
    const router = renderAt('/command?preset=evening_grid_failure&hour=20')
    await dashboard()
    fireEvent.click(screen.getByRole('radio', { name: 'Without GridWise' }))
    expect(router.state.location.search).toContain('view=baseline')
    expect(screen.getByRole('group', { name: 'Campus energy flows, 20:00–21:00, without GridWise' })).toBeTruthy()
    expect(screen.getByText(/Shown without GridWise; the dashed line is grid use with it/)).toBeTruthy()
    // The baseline discharged 50 kW at 20:00 in the fixture.
    const inspector = screen.getByRole('table', { name: 'The hour 20:00–21:00, with and without GridWise' })
    const row = within(inspector).getByRole('rowheader', { name: /From the battery/ }).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell')[0].textContent).toBe('50.0 kW')
  })

  it('runs a newly selected preset and resets the hour to its first outage', async () => {
    const fetchMock = backend()
    const router = renderAt('/command')
    await dashboard()
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'evening_grid_failure' } })
    expect(router.state.location.search).toContain('preset=evening_grid_failure')
    expect(await screen.findByRole('group', { name: 'Campus energy flows, 18:00–19:00, with GridWise' }, PAGE)).toBeTruthy()
    expect(runBodies(fetchMock)).toEqual(['{"preset":"normal_day"}', '{"preset":"evening_grid_failure"}'])
  })
})

describe('resilience snapshot', () => {
  it('summarises load service from the same run and links to the Resilience Center in context', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure&hour=18')
    await dashboard()
    const snapshot = screen.getByRole('heading', { name: 'Blackout protection' }).closest('section') as HTMLElement
    expect(within(snapshot).getByText('Essentials protected')).toBeTruthy()
    expect(within(snapshot).getByText('Essential buildings keep full power. To make that possible, 350.0 kWh of less urgent use is paused.')).toBeTruthy()
    expect(within(snapshot).getByText('100.0%')).toBeTruthy()
    expect(within(snapshot).getByLabelText('+1.2 pts, better than without GridWise')).toBeTruthy()
    expect(within(snapshot).getByText('Without GridWise: 20.0 kWh')).toBeTruthy()
    expect(within(snapshot).getByText('3 h blackout, 18:00–21:00')).toBeTruthy()
    expect(within(snapshot).getByRole('link', { name: 'Open in Resilience Center' }).getAttribute('href')).toBe(
      '/resilience?preset=evening_grid_failure&view=optimized&hour=18',
    )
  })
})

describe('the day, hour by hour', () => {
  it('draws supply and use for every hour and inspects the selected one', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure&hour=18')
    await dashboard()
    const board = screen.getByRole('region', { name: 'The day, hour by hour' })
    expect(within(board).getByText(/Above the line: where the power came from/)).toBeTruthy()
    const slider = within(board).getByRole('slider', { name: 'Hour on the dispatch board' })
    expect(slider.getAttribute('aria-valuetext')).toBe('18:00–19:00')
    fireEvent.keyDown(slider, { key: 'ArrowRight' })
    expect(within(board).getByRole('table', { name: 'The hour 19:00–20:00, with and without GridWise' })).toBeTruthy()
    expect(within(board).getByText('Blackout')).toBeTruthy()
  })
})

describe('optimization summary', () => {
  it('leads with operational warnings, groups metric trade-offs, and shows stages and assumptions', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure')
    await dashboard()
    const summary = screen.getByRole('heading', { name: 'How the plan was made' }).closest('section') as HTMLElement
    expect(within(summary).getByText('Things to watch (1)')).toBeTruthy()
    expect(within(summary).getByText('Test warning: flexible demand is curtailed.')).toBeTruthy()
    expect(within(summary).getByText('1 number where GridWise does worse than no planning')).toBeTruthy()
    expect(within(summary).getByText('Essentials first, in 4 steps')).toBeTruthy()
    const optima = within(summary).getAllByText(/^Best result:/).map((el) => el.parentElement?.textContent)
    expect(optima).toEqual(['Best result: 0.0 kWh', 'Best result: 350.0 kWh', 'Best result: 0.0 kWh', 'Best result: ₹31,000'])
    expect(within(summary).getByText('2 assumptions behind these numbers')).toBeTruthy()
    expect(within(summary).getByText('120 ms')).toBeTruthy()
  })
})

describe('workspace navigation', () => {
  const mainNav = () => screen.getAllByRole('navigation', { name: 'Main' })[0]

  it('links every workspace and carries the context into the Twin and Resilience Center', async () => {
    backend()
    renderAt('/command?preset=evening_grid_failure&view=baseline&hour=19')
    await dashboard()
    const link = (name: RegExp) => within(mainNav()).getByRole('link', { name })
    expect(link(/^Command Center/).getAttribute('aria-current')).toBe('page')
    expect(link(/^Digital Twin/).getAttribute('href')).toBe('/twin?preset=evening_grid_failure&view=baseline&hour=19')
    expect(link(/^Resilience Center/).getAttribute('href')).toBe('/resilience?preset=evening_grid_failure&view=baseline&hour=19')
    expect(link(/^Optimization Studio/).getAttribute('href')).toBe('/studio')
    expect(link(/^Analytics/).getAttribute('href')).toBe('/analytics?preset=evening_grid_failure&view=baseline&hour=19')
    expect(link(/^Copilot/).getAttribute('href')).toBe('/copilot?preset=evening_grid_failure&view=baseline&hour=19')
  })

  it('opens the Resilience Center on the same preset without solving again', async () => {
    const fetchMock = backend()
    const router = renderAt('/command?preset=evening_grid_failure&hour=19')
    await dashboard()
    fireEvent.click(within(mainNav()).getByRole('link', { name: /^Resilience Center/ }))
    expect(await screen.findByRole('heading', { name: 'Why essential buildings come first' }, { timeout: 15_000 })).toBeTruthy()
    // The link carries the full context the Command Center resolved, schedule included.
    expect(router.state.location.search).toBe('?preset=evening_grid_failure&view=optimized&hour=19')
    // The Resilience Center also runs the other presets for its outcome pills; the selected one is not solved twice.
    expect(runBodies(fetchMock).filter((body) => body === '{"preset":"evening_grid_failure"}')).toHaveLength(1)
  }, 30_000)
})
