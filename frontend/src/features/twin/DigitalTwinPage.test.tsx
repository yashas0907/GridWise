import { QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'
import { makeResilienceRun, resiliencePresets } from '../../test/resilienceFixture'

type Reply = { status: number; body: unknown } | 'never'
const PAGE = { timeout: 5000 }

function backend(run?: (preset: string) => Reply) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let reply: Reply = { status: 404, body: { detail: 'Not Found' } }
    if (url.endsWith('/api/health')) reply = { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
    else if (url.endsWith('/api/energy/presets')) reply = { status: 200, body: resiliencePresets }
    else if (url.includes('/api/energy/presets/')) reply = { status: 200, body: makeResilienceRun().scenario }
    else if (url.endsWith('/api/optimization/run')) {
      const preset = (JSON.parse(String(init?.body ?? '{}')) as { preset?: string }).preset ?? ''
      reply = run ? run(preset) : { status: 200, body: makeResilienceRun(preset === 'normal_day' ? 'normal' : 'outage') }
    }
    if (reply === 'never') return new Promise<Response>(() => {})
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** Pretend to be a browser with the given media features (layout width, reduced motion). */
function media(features: { wide?: boolean; reducedMotion?: boolean }) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: (query.includes('min-width') && !!features.wide) || (query.includes('reduced-motion') && !!features.reducedMotion),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }))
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

const map = () => screen.findByRole('group', { name: /^Campus energy flows/ }, PAGE)
const flowEl = (id: string) => document.querySelector(`[data-flow="${id}"]`) as SVGElement
const node = (name: RegExp) => screen.getByRole('button', { name })
const hourOf = (router: ReturnType<typeof renderAt>) => new URLSearchParams(router.state.location.search).get('hour')

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the twin draws the backend schedule', () => {
  it('opens on the shared default scenario when nothing was chosen yet', async () => {
    const fetchMock = backend()
    renderAt('/twin')
    expect((await map()).getAttribute('aria-label')).toBe('Campus energy flows, 12:00–13:00, with GridWise')
    const bodies = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => init?.body)
    expect(bodies).toEqual(['{"preset":"normal_day"}'])
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('normal_day')
  })

  it('opens an outage scenario at its first outage hour, from a real run request', async () => {
    const fetchMock = backend()
    renderAt('/twin?preset=evening_grid_failure')
    expect((await map()).getAttribute('aria-label')).toBe('Campus energy flows, 18:00–19:00, with GridWise')
    const bodies = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => init?.body)
    expect(bodies).toEqual(['{"preset":"evening_grid_failure"}'])
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('evening_grid_failure')
  })

  it('shows an outage: cut grid link, dimmed grid, battery and solar response, unserved load', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    expect(flowEl('grid').dataset).toMatchObject({ state: 'disconnected', direction: 'none' })
    expect(document.querySelector('[data-node="grid"]')?.getAttribute('data-dimmed')).toBe('true')
    expect(node(/^Grid: blackout, disconnected/)).toBeTruthy()
    expect(flowEl('battery').dataset).toMatchObject({ state: 'active', direction: 'toBus' })
    expect(node(/^Flexible buildings: 20\.0 kW powered of 130\.0 kW needed, 110\.0 kW without power/)).toBeTruthy()
    expect(screen.getAllByText('Blackout this hour').length).toBeGreaterThan(0)
    expect(within(screen.getByLabelText('Selected hour, with GridWise')).getByText('Disconnected, 0 kW')).toBeTruthy()
    expect(screen.getByRole('button', { name: '18:00–19:00: blackout, 110.0 kW flexible use paused, battery giving power' })).toBeTruthy()
  })

  it('selecting an hour changes every flow, and the battery direction flips when it charges', async () => {
    backend()
    const router = renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    fireEvent.change(screen.getByLabelText('Hour shown in the twin'), { target: { value: '21' } })
    expect(hourOf(router)).toBe('21')
    expect(flowEl('battery').dataset).toMatchObject({ state: 'active', direction: 'fromBus' })
    expect(flowEl('grid').dataset).toMatchObject({ state: 'active', direction: 'toBus' })
    fireEvent.click(screen.getByRole('button', { name: /^03:00–04:00: grid on/ }))
    expect(hourOf(router)).toBe('3')
  })

  it('draws zero flows as inactive', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=3')
    await map()
    expect(flowEl('solar').dataset).toMatchObject({ state: 'idle', direction: 'none', animated: 'false' })
    expect(flowEl('ev').dataset).toMatchObject({ state: 'idle', direction: 'none' })
  })

  it('switches every value between the optimized and baseline schedules', async () => {
    backend()
    const router = renderAt('/twin?preset=evening_grid_failure&hour=20')
    await map()
    expect(node(/^Essential buildings: 70\.0 kW powered of 70\.0 kW needed\. Show details/)).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Without GridWise' }))
    expect(router.state.location.search).toContain('view=baseline')
    expect((await map()).getAttribute('aria-label')).toContain('without GridWise')
    expect(node(/^Essential buildings: 50\.0 kW powered of 70\.0 kW needed, 20\.0 kW without power/)).toBeTruthy()
  })
})

describe('playback only changes the hour shown', () => {
  it('plays, pauses, changes speed, restarts and stops at the end of the day', async () => {
    backend()
    const router = renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    fireEvent.click(screen.getByRole('button', { name: 'Play through the day' }))
    act(() => vi.advanceTimersByTime(1000))
    expect(hourOf(router)).toBe('19')
    act(() => vi.advanceTimersByTime(1000))
    expect(hourOf(router)).toBe('20')

    fireEvent.click(screen.getByRole('button', { name: 'Pause playback' }))
    act(() => vi.advanceTimersByTime(5000))
    expect(hourOf(router)).toBe('20')

    fireEvent.click(screen.getByRole('radio', { name: '4×' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play through the day' }))
    act(() => vi.advanceTimersByTime(250))
    expect(hourOf(router)).toBe('21')
    act(() => vi.advanceTimersByTime(250))
    act(() => vi.advanceTimersByTime(250))
    expect(hourOf(router)).toBe('23')
    // Stopped on the last hour, not wrapped around.
    act(() => vi.advanceTimersByTime(2000))
    expect(hourOf(router)).toBe('23')
    expect(screen.getByRole('button', { name: 'Play through the day' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Restart from 00:00' }))
    expect(hourOf(router)).toBe('0')
    act(() => vi.advanceTimersByTime(250))
    expect(hourOf(router)).toBe('1')
  })
})

describe('node details', () => {
  it('open for a clicked or keyboard-activated node, with both schedules side by side', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=20')
    await map()
    // Battery is selected by default.
    expect(screen.getByRole('table', { name: 'Battery, 20:00–21:00, with and without GridWise' })).toBeTruthy()

    fireEvent.click(node(/^Grid:/))
    const grid = screen.getByRole('table', { name: 'Grid, 20:00–21:00, with and without GridWise' })
    const availability = within(grid).getByRole('rowheader', { name: 'Status' }).closest('tr') as HTMLElement
    expect(within(availability).getAllByRole('cell').map((c) => c.textContent)).toEqual(['Blackout', 'Blackout'])
    expect(node(/^Grid:/).getAttribute('aria-pressed')).toBe('true')

    fireEvent.keyDown(node(/^Essential buildings:/), { key: 'Enter' })
    const critical = screen.getByRole('table', { name: 'Essential buildings, 20:00–21:00, with and without GridWise' })
    const unserved = within(critical).getByRole('rowheader', { name: 'Without power' }).closest('tr') as HTMLElement
    expect(within(unserved).getAllByRole('cell').map((c) => c.textContent)).toEqual(['20.0 kW', '0.0 kW'])

    fireEvent.keyDown(node(/^Power hub:/), { key: ' ' })
    const bus = screen.getByRole('table', { name: 'Power hub, 20:00–21:00, with and without GridWise' })
    const diff = within(bus).getByRole('rowheader', { name: 'Difference' }).closest('tr') as HTMLElement
    expect(within(diff).getAllByRole('cell').map((c) => c.textContent)).toEqual(['0.000 kW', '0.000 kW'])

    fireEvent.click(node(/^EV chargers:/))
    expect(screen.getByRole('table', { name: 'EV chargers, 20:00–21:00, with and without GridWise' })).toBeTruthy()
    expect(screen.getByText(/The cars are plugged in only 08:00–18:00; 120 kWh delivered/)).toBeTruthy()
  })
})

describe('opening on a node from another workspace', () => {
  it('honours ?node= and falls back to the battery for an unknown value', async () => {
    backend()
    const first = renderAt('/twin?preset=evening_grid_failure&hour=18&node=critical')
    await map()
    expect(screen.getByRole('table', { name: 'Essential buildings, 18:00–19:00, with and without GridWise' })).toBeTruthy()
    fireEvent.click(node(/^Grid:/))
    expect(first.state.location.search).toContain('node=grid')
    cleanup()
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18&node=reactor')
    await map()
    expect(screen.getByRole('table', { name: 'Battery, 18:00–19:00, with and without GridWise' })).toBeTruthy()
  })
})

describe('motion, layout and the table alternative', () => {
  it('animates active flows, and keeps them still for reduced motion with arrows still showing direction', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    expect(flowEl('battery').dataset.animated).toBe('true')
    expect(flowEl('battery').querySelector('.twin-flow-animated')).not.toBeNull()
  })

  it('respects prefers-reduced-motion', async () => {
    media({ reducedMotion: true })
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    expect(flowEl('battery').dataset.animated).toBe('false')
    expect(flowEl('battery').querySelector('.twin-flow-animated')).toBeNull()
    expect(flowEl('battery').querySelector('polygon')).not.toBeNull()
  })

  it('on phones leaves the numbers off the campus and lists every asset beside it', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18')
    expect((await map()).getAttribute('data-layout')).toBe('narrow')
    expect((await map()).querySelector('.rig-tag')).toBeNull()
    const inspector = screen.getByRole('complementary', { name: 'Equipment inspector' })
    expect(within(inspector).getByRole('button', { name: 'Inspect Flexible buildings, 20.0 kW' })).toBeTruthy()
    fireEvent.click(within(inspector).getByRole('button', { name: /^Inspect Grid/ }))
    expect(within(inspector).getByRole('heading', { level: 2, name: 'Grid' })).toBeTruthy()
  })

  it('wide layout', async () => {
    media({ wide: true })
    backend()
    renderAt('/twin?preset=evening_grid_failure&hour=18')
    expect((await map()).getAttribute('data-layout')).toBe('wide')
    expect(node(/^Essential buildings:/)).toBeTruthy()
  })

  it('offers every hour as a table, and selecting a row moves the map', async () => {
    backend()
    const router = renderAt('/twin?preset=evening_grid_failure&hour=18')
    await map()
    fireEvent.click(screen.getByText('Show the day with GridWise as a table'))
    const table = screen.getByRole('table', { name: 'Hourly energy flows, with GridWise (kW unless stated)' })
    expect(within(table).getAllByRole('row')).toHaveLength(25)
    const row = within(table).getByRole('button', { name: '20:00–21:00' }).closest('tr') as HTMLElement
    expect(within(row).getAllByRole('cell')[0].textContent).toBe('outage')
    fireEvent.click(within(table).getByRole('button', { name: '20:00–21:00' }))
    expect(hourOf(router)).toBe('20')
  })
})

describe('scenario context and states', () => {
  it('remembers the chosen scenario, schedule and hour across a reload without URL parameters', async () => {
    backend()
    renderAt('/twin?preset=evening_grid_failure&view=baseline&hour=20')
    await map()
    expect(JSON.parse(localStorage.getItem('gridwise-scenario') ?? '{}')).toEqual({ preset: 'evening_grid_failure', view: 'baseline', hour: 20 })
    cleanup()
    renderAt('/twin')
    expect((await map()).getAttribute('aria-label')).toBe('Campus energy flows, 20:00–21:00, without GridWise')
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('evening_grid_failure')
  })

  it('a scenario chosen here is the one the Command Center and the top bar show', async () => {
    backend()
    const router = renderAt('/twin?preset=evening_grid_failure')
    await map()
    expect(screen.getByTitle(/Every workspace shows this scenario/).textContent).toContain('Evening')
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('link', { name: /^Command Center/ }))
    // The Command Center route is lazily loaded; its first compile in the test runner can be slow.
    expect(await screen.findByRole('region', { name: 'Energy performance indicators' }, { timeout: 15_000 })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/command')
    expect(new URLSearchParams(router.state.location.search).get('preset')).toBe('evening_grid_failure')
    expect((screen.getByLabelText('Scenario') as HTMLSelectElement).value).toBe('evening_grid_failure')
  }, 30_000)

  it('falls back safely for an unknown preset, view or hour', async () => {
    backend()
    renderAt('/twin?preset=earthquake&view=sideways&hour=99')
    // Unknown preset: the shared default (normal day, no outage) at midday.
    expect((await map()).getAttribute('aria-label')).toBe('Campus energy flows, 12:00–13:00, with GridWise')
  })

  it('changes preset from the selector and shares the context with the Resilience Center', async () => {
    const fetchMock = backend()
    const router = renderAt('/twin?preset=evening_grid_failure&view=baseline&hour=19')
    await map()
    const link = screen.getByRole('link', { name: 'Open in Resilience Center' })
    expect(link.getAttribute('href')).toBe('/resilience?preset=evening_grid_failure&view=baseline&hour=19')
    fireEvent.change(screen.getByLabelText('Scenario'), { target: { value: 'normal_day' } })
    expect(router.state.location.search).toContain('preset=normal_day')
    expect((await screen.findByRole('group', { name: 'Campus energy flows, 12:00–13:00, without GridWise' }, PAGE))).toBeTruthy()
    expect(fetchMock.mock.calls.map(([, init]) => init?.body)).toContain('{"preset":"normal_day"}')
  })

  it('links from the Resilience Center into the same hour of the twin', async () => {
    backend()
    renderAt('/resilience?preset=evening_grid_failure&hour=20')
    const link = await screen.findByRole('link', { name: 'See this hour in the Digital Twin' }, PAGE)
    expect(link.getAttribute('href')).toBe('/twin?preset=evening_grid_failure&view=optimized&hour=20')
  })

  it('shows a loading state while the run is solving, and the backend explanation if it fails', async () => {
    backend(() => 'never')
    renderAt('/twin')
    expect(await screen.findByLabelText('Loading the twin', {}, PAGE)).toBeTruthy()
    expect(screen.queryByRole('group', { name: /^Campus energy flows/ })).toBeNull()
  })

  it('shows the infeasibility explanation and no map', async () => {
    backend(() => ({
      status: 422,
      body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage.'] } },
    }))
    renderAt('/twin')
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    expect(screen.queryByRole('group', { name: /^Campus energy flows/ })).toBeNull()
  })
})
