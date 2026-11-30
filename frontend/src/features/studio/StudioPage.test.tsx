import { QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CampusScenario, OptimizationRunRequest } from '../../api/types'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'
import { testScenario } from '../../test/fixtures'
import { makeResilienceRun } from '../../test/resilienceFixture'
import { encodeOverrides } from './studioModel'

type Reply = { status: number; body: unknown } | 'network-error' | 'never'
const PAGE = { timeout: 5000 }

// Preset A: the fixture campus with load shedding on. Default day: the same with it off.
const presetA = makeResilienceRun('normal').scenario
const defaultDay = { ...testScenario, name: 'Default campus day' }

/** A custom run echoes the scenario it received, as the backend does. */
function customRun(scenario: CampusScenario) {
  const run = makeResilienceRun('outage')
  return { ...run, scenario, scenario_name: scenario.name }
}

function backend(onRun?: (body: OptimizationRunRequest) => Reply) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    let reply: Reply = { status: 404, body: { detail: 'Not Found' } }
    if (url.endsWith('/api/health')) reply = { status: 200, body: { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' } }
    else if (url.endsWith('/api/energy/presets/normal_day')) reply = { status: 200, body: presetA }
    else if (url.endsWith('/api/energy/scenario')) reply = { status: 200, body: defaultDay }
    else if (url.endsWith('/api/optimization/run')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as OptimizationRunRequest
      reply = onRun
        ? onRun(body)
        : { status: 200, body: body.scenario ? customRun(body.scenario as CampusScenario) : makeResilienceRun('normal') }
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

const ready = () => screen.findByLabelText('Battery size', {}, PAGE)
const runButton = () => screen.getByRole('button', { name: /Run optimization|Running…/ })
const runBodies = (fetchMock: ReturnType<typeof backend>) =>
  fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/api/optimization/run')).map(([, init]) => JSON.parse(String(init?.body)) as OptimizationRunRequest)

function type(label: string, value: string) {
  const input = screen.getByLabelText(label)
  fireEvent.change(input, { target: { value } })
  fireEvent.keyDown(input, { key: 'Enter' })
}

afterEach(() => vi.unstubAllGlobals())

describe('draft and run', () => {
  it('opens on preset A, loads its scenario, and never runs while editing', async () => {
    const fetchMock = backend()
    const router = renderAt('/studio')
    await ready()
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/api/energy/presets/normal_day'))).toBe(true)
    expect(screen.getByRole('radio', { name: 'A - Normal campus day' }).getAttribute('aria-checked')).toBe('true')
    type('Battery size', '1200')
    fireEvent.click(screen.getByRole('button', { name: /^Grid and blackouts/ }))
    fireEvent.change(screen.getByRole('slider', { name: 'Most the grid can supply slider' }), { target: { value: '450' } })
    expect(runBodies(fetchMock)).toHaveLength(0)
    expect(screen.getByText('Battery size: 500 kWh → 1,200 kWh')).toBeTruthy()
    expect(screen.getByText(/2 changes/)).toBeTruthy()
    expect(new URLSearchParams(router.state.location.search).get('c')).toBe(encodeOverrides({ batteryCapacity: 1200, gridLimit: 450 }))
    expect(screen.getByText('Change something, then let GridWise plan it')).toBeTruthy()
  })

  it('sends the exact custom scenario, then the base for comparison, and shows both', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    fireEvent.click(runButton())
    expect(await screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)).toBeTruthy()
    const [custom, base] = runBodies(fetchMock)
    expect(custom.preset).toBeUndefined()
    expect(custom.scenario?.battery?.capacity_kwh).toBe(1200)
    expect(custom.scenario?.battery?.max_charge_kw).toBe(presetA.battery.max_charge_kw)
    expect(custom.scenario?.building_demand_kw).toEqual(presetA.building_demand_kw)
    expect(custom.scenario?.resilience?.allow_load_shedding).toBe(true)
    expect(custom.scenario?.name).toBe('Studio: based on A - Normal campus day')
    expect(base).toEqual({ preset: 'normal_day' })
    expect(screen.getByText('Studio: based on A - Normal campus day', { selector: 'h2' })).toBeTruthy()
    expect(await screen.findByRole('table', { name: 'Your version against the original, both planned by GridWise' }, PAGE)).toBeTruthy()
    expect(screen.getByText('Written from the plan’s own numbers by fixed rules, not an AI chatbot.')).toBeTruthy()
  })

  it('sends one request for a double click, then marks the results up to date', async () => {
    const fetchMock = backend(() => 'never')
    renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    const button = runButton()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(runBodies(fetchMock).filter((body) => body.scenario)).toHaveLength(1)
    expect((runButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Running…')).toBeTruthy()
  })

  it('a starting point fills in existing inputs, opens their group and runs nothing', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await ready()
    const before = runBodies(fetchMock).length
    fireEvent.click(screen.getByRole('button', { name: /^Evening blackout/ }))
    expect(screen.getByRole('button', { name: /^Evening blackout/ }).getAttribute('aria-pressed')).toBe('true')
    // The change shows up like a manual edit: a chip in the run bar that resets it.
    expect(within(screen.getByRole('list', { name: 'Changed inputs' })).getByRole('button', { name: /^Blackout hours: .* Reset to the original$/ })).toBeTruthy()
    expect(runBodies(fetchMock)).toHaveLength(before)
    // A collapsed group opens when a starting point changes one of its inputs.
    fireEvent.click(screen.getByRole('button', { name: /^Price carbon higher/ }))
    expect(screen.getByRole('button', { name: /^What GridWise cares about/ }).getAttribute('aria-expanded')).toBe('true')
  })

  it('on stacked layouts, Run brings the results into view, focuses them and confirms completion', async () => {
    backend()
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    renderAt('/studio')
    await ready()
    fireEvent.click(runButton())
    await act(() => new Promise((resolve) => setTimeout(resolve, 120)))
    const results = screen.getByRole('region', { name: 'Results' })
    expect(scrolled).toHaveBeenCalled()
    expect(document.activeElement).toBe(results)
    await screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)
    expect(screen.getByText(/Done\. The results match your current settings/)).toBeTruthy()
    // The sticky run bar says when the shown results ran and with what (this browser's clock).
    expect(screen.getByText(/^Last run \d\d:\d\d.* \(this browser\): the original scenario, unchanged\.$/)).toBeTruthy()
    // The jump stays available for later visits to the results.
    scrolled.mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'View results' }))
    expect(scrolled).toHaveBeenCalledTimes(1)
    delete (Element.prototype as Partial<Element>).scrollIntoView
  })

  it('side by side, Run never scrolls the page', async () => {
    backend()
    const scrolled = vi.fn()
    Element.prototype.scrollIntoView = scrolled
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({ ...original(query), matches: query === '(min-width: 1280px)' })) as typeof window.matchMedia
    try {
      renderAt('/studio')
      await ready()
      fireEvent.click(runButton())
      await act(() => new Promise((resolve) => setTimeout(resolve, 120)))
      await screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)
      expect(scrolled).not.toHaveBeenCalled()
    } finally {
      window.matchMedia = original
      delete (Element.prototype as Partial<Element>).scrollIntoView
    }
  })

  it('runs the base unchanged as the shared preset request, without a second comparison run', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await ready()
    fireEvent.click(runButton())
    await screen.findByRole('region', { name: 'Energy performance indicators' }, PAGE)
    expect(runBodies(fetchMock)).toEqual([{ preset: 'normal_day' }])
    expect(screen.getByText(/Nothing changed: this is the starting scenario as it is/)).toBeTruthy()
    expect(screen.queryByRole('table', { name: /against the original/ })).toBeNull()
    expect((runButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/The results match your current settings/)).toBeTruthy()
  })

  it('keeps preset and custom results apart: a reset shows the base’s own result from the cache', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    fireEvent.click(runButton())
    await screen.findByText('Studio: based on A - Normal campus day', { selector: 'h2' }, PAGE)
    expect(screen.getByText(/You changed something since the last run|The results match your current settings/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset to the original' }))
    fireEvent.click(runButton())
    expect(await screen.findByText(/Nothing changed/, {}, PAGE)).toBeTruthy()
    expect(screen.queryByText('Studio: based on A - Normal campus day', { selector: 'h2' })).toBeNull()
    // The base request was already fetched for the comparison, so no third request is sent.
    expect(runBodies(fetchMock)).toHaveLength(2)
  })

  it('marks results as stale when the draft changes after a run', async () => {
    backend()
    renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    fireEvent.click(runButton())
    await screen.findByRole('region', { name: 'Run details' }, PAGE)
    type('Battery size', '1500')
    expect(screen.getByText(/You changed something since the last run/)).toBeTruthy()
    expect((runButton() as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('validation before sending', () => {
  it('blocks the run until a cross-field problem is fixed', async () => {
    const fetchMock = backend()
    renderAt('/studio')
    await ready()
    type('Charge the cars need', '450')
    expect(screen.getByText('450 kWh cannot be delivered in the window: 10 h × 40 kW = 400 kWh.')).toBeTruthy()
    expect((runButton() as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText(/1 setting needs fixing/)).toBeTruthy()
    fireEvent.click(runButton())
    expect(runBodies(fetchMock)).toHaveLength(0)
  })

  it('keeps typed values inside the control’s range', async () => {
    backend()
    renderAt('/studio')
    await ready()
    type('Battery size', '99999')
    expect((screen.getByLabelText('Battery size') as HTMLInputElement).value).toBe('3200')
  })
})

describe('backend errors', () => {
  it('puts 422 field errors on the control that set the field', async () => {
    backend(() => ({
      status: 422,
      body: { detail: [{ type: 'greater_than', loc: ['body', 'scenario', 'battery', 'capacity_kwh'], msg: 'Input should be greater than 0' }] },
    }))
    renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    fireEvent.click(runButton())
    expect(await screen.findByText('Backend: Input should be greater than 0', {}, PAGE)).toBeTruthy()
    expect(screen.getByLabelText('Battery size').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('The fields the backend rejected are marked on the controls.')).toBeTruthy()
  })

  it('explains an infeasible outage without load shedding, and changes nothing by itself', async () => {
    const fetchMock = backend((body) =>
      body.scenario
        ? { status: 422, body: { detail: { code: 'optimization_infeasible', message: 'The scenario is infeasible.', diagnostics: ['Hour 18: grid outage. Building demand exceeds full battery discharge.'] } } }
        : { status: 200, body: makeResilienceRun('normal') },
    )
    renderAt('/studio?base=default')
    await ready()
    expect(screen.getByRole('radio', { name: 'Default campus day' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^Grid and blackouts/ }))
    const hours = screen.getByRole('group', { name: 'Blackout hours' })
    fireEvent.click(within(hours).getByRole('button', { name: '18:00–19:00' }))
    fireEvent.click(runButton())
    expect(await screen.findByText('No feasible schedule', {}, PAGE)).toBeTruthy()
    expect(screen.getByText('Hour 18: grid outage. Building demand exceeds full battery discharge.')).toBeTruthy()
    expect(screen.getByText('Likely cause: a blackout, and pausing power is not allowed')).toBeTruthy()
    const shedding = screen.getByRole('switch', { name: 'Allow pausing power when short' })
    expect(shedding.getAttribute('aria-checked')).toBe('false')
    const before = runBodies(fetchMock).length
    fireEvent.click(screen.getByRole('button', { name: 'Allow pausing power in my draft' }))
    expect(shedding.getAttribute('aria-checked')).toBe('true')
    expect(runBodies(fetchMock)).toHaveLength(before)
  })

  it('warns prominently when the baseline is not a valid reference', async () => {
    backend((body) => {
      const run = customRun(body.scenario as CampusScenario)
      return {
        status: 200,
        body: {
          ...run,
          baseline_feasible: false,
          baseline_violations: ['grid import above the grid limit in hour 10'],
          warnings: [
            'Baseline schedule: grid import above the grid limit in hour 10.',
            'The baseline breaks at least one constraint, so the improvement figures compare against an infeasible reference and should not be presented as savings.',
          ],
        },
      }
    })
    renderAt('/studio')
    await ready()
    type('Most the grid can supply', '450')
    fireEvent.click(runButton())
    const alert = await screen.findByRole('alert', { name: 'The no-GridWise comparison is not valid' }, PAGE)
    expect(within(alert).getByText(/the comparisons below are not real savings/)).toBeTruthy()
    expect(within(alert).getByText('Baseline schedule: grid import above the grid limit in hour 10.')).toBeTruthy()
  })

  it('explains an unreachable backend', async () => {
    backend(() => 'network-error')
    renderAt('/studio')
    await ready()
    fireEvent.click(runButton())
    expect(await screen.findByText('Backend unreachable', {}, PAGE)).toBeTruthy()
  })

  it('shows an honest solving state while the backend works', async () => {
    backend(() => 'never')
    renderAt('/studio')
    await ready()
    fireEvent.click(runButton())
    expect(screen.getByText(/The solver does not report progress/)).toBeTruthy()
  })
})

describe('shared links', () => {
  it('restores the base and changed controls without running anything', async () => {
    const fetchMock = backend()
    renderAt(`/studio?base=default&c=${encodeOverrides({ gridLimit: 450, outageHours: [18, 19] })}`)
    await ready()
    expect(screen.getByRole('radio', { name: 'Default campus day' }).getAttribute('aria-checked')).toBe('true')
    expect((screen.getByLabelText('Most the grid can supply') as HTMLInputElement).value).toBe('450')
    expect(within(screen.getByRole('group', { name: 'Blackout hours' })).getByRole('button', { name: '18:00–19:00, blackout' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText(/2 changes/)).toBeTruthy()
    expect(runBodies(fetchMock)).toHaveLength(0)
  })

  it('ignores invalid parts of a link and says so', async () => {
    const fetchMock = backend()
    const bad = btoa(JSON.stringify({ gridLimit: 450, batteryCapacity: -1, hack: 1 })).replace(/=+$/, '')
    renderAt(`/studio?base=moon&c=${bad}`)
    await ready()
    expect(screen.getByText(/Part of this link could not be used and was ignored: unknown base "moon", Battery size, hack/)).toBeTruthy()
    expect((screen.getByLabelText('Most the grid can supply') as HTMLInputElement).value).toBe('450')
    expect(runBodies(fetchMock)).toHaveLength(0)
  })
})

describe('switching the base', () => {
  it('asks before switching with unsaved changes, and can keep or discard them', async () => {
    backend()
    const router = renderAt('/studio')
    await ready()
    type('Battery size', '1200')
    fireEvent.click(screen.getByRole('radio', { name: 'Default campus day' }))
    const dialog = screen.getByRole('alertdialog')
    expect(within(dialog).getByText(/Switch to “Default campus day” with 1 changed input\?/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.search).not.toContain('base=default')

    fireEvent.click(screen.getByRole('radio', { name: 'Default campus day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Keep my changes' }))
    expect(router.state.location.search).toContain('base=default')
    expect(await screen.findByText('Battery size: 500 kWh → 1,200 kWh', {}, PAGE)).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: 'A - Normal campus day' }))
    fireEvent.click(screen.getByRole('button', { name: 'Discard my changes' }))
    expect(router.state.location.search).not.toContain('c=')
    expect(screen.getByText('No changes')).toBeTruthy()
  })

  it('switches immediately when nothing changed', async () => {
    backend()
    const router = renderAt('/studio')
    await ready()
    fireEvent.click(screen.getByRole('radio', { name: 'Default campus day' }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(router.state.location.search).toContain('base=default')
  })
})

describe('keyboard and screen readers', () => {
  it('moves through the hour selector with arrow keys and toggles with the keyboard', async () => {
    backend()
    renderAt('/studio')
    await ready()
    fireEvent.click(screen.getByRole('button', { name: /^Grid and blackouts/ }))
    const hours = within(screen.getByRole('group', { name: 'Blackout hours' }))
    const first = hours.getByRole('button', { name: '00:00–01:00' })
    expect(first.getAttribute('tabindex')).toBe('0')
    expect(hours.getByRole('button', { name: '01:00–02:00' }).getAttribute('tabindex')).toBe('-1')
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowLeft' })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('23:00–24:00')
    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' })
    expect(document.activeElement).toBe(first)
    fireEvent.click(first) // Space/Enter on a button activate it as a click
    expect(hours.getByRole('button', { name: '00:00–01:00, blackout' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('labels every control, announces run status, and reports changes on the switch', async () => {
    backend()
    renderAt('/studio')
    await ready()
    fireEvent.click(screen.getByRole('button', { name: /^Grid and blackouts/ }))
    const shedding = screen.getByRole('switch', { name: 'Allow pausing power when short' })
    expect(shedding.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(shedding)
    expect(shedding.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('button', { name: 'Reset Allow pausing power when short to Allowed' })).toBeTruthy()
    expect(screen.getByText(/Nothing has run yet/).closest('[role="status"]')).toBeTruthy()
    for (const label of ['Amount of solar panels', 'Power the buildings need', 'Battery size', 'Charger power', 'Most the grid can supply', 'Peak charge', 'Carbon price']) {
      expect(screen.getByLabelText(label)).toBeTruthy()
    }
  })

  it('keeps Advanced collapsed until opened', async () => {
    backend()
    renderAt('/studio')
    await ready()
    const toggle = screen.getByRole('button', { name: /Advanced/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('spinbutton', { name: 'Never below' })).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('spinbutton', { name: 'Never below' })).toBeTruthy()
  })
})
