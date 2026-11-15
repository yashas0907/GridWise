/**
 * The landing is always the cinematic story, with no version choice. Under reduced motion it
 * plays calmly (scroll-driven only), still without asking the visitor.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OptimizationRunResponse } from '../../api/types'
import { createQueryClient } from '../../app/queryClient'
import { routes } from '../../app/routes'

// jsdom has no WebGL: pretend the device can draw 3D, and stand in for the 3D story itself.
vi.mock('../campus3d/webgl', () => ({ webglAvailable: () => true }))
vi.mock('./cinematic/CinematicLanding', () => ({ CinematicLanding: ({ calm }: { calm?: boolean }) => <div data-testid="cinematic-story" data-calm={calm ? 'yes' : 'no'}>cinematic story</div> }))

const live = (id: string) => JSON.parse(readFileSync(join(__dirname, '../../test/live', `${id}.json`), 'utf8')) as OptimizationRunResponse
const presets = JSON.parse(readFileSync(join(__dirname, '../../test/live/presets.json'), 'utf8'))
const PAGE = { timeout: 5000 }

function backend() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      let body: unknown = { detail: 'Not Found' }
      let status = 200
      if (url.endsWith('/api/health')) body = { status: 'ok', service: 'GridWise API', version: '0.1.0', environment: 'test', timestamp: '' }
      else if (url.endsWith('/api/energy/presets')) body = presets
      else if (url.endsWith('/api/optimization/run')) body = live((JSON.parse(String(init?.body)) as { preset: string }).preset)
      else status = 404
      return new Response(JSON.stringify(body), { status })
    }),
  )
}

/** A system media setting: true when the OS asks for reduced motion. */
function systemReducedMotion(reduce: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce') ? reduce : query.includes('prefers-reduced-motion: no-preference') ? !reduce : false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }))
}

function renderLanding() {
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />
    </QueryClientProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('landing entry', () => {
  it('opens directly into the cinematic story, with no version choice', async () => {
    systemReducedMotion(false)
    backend()
    renderLanding()
    expect(await screen.findByTestId('cinematic-story', {}, PAGE)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /cinematic version|still version/i })).toBeNull()
    expect(screen.queryByText(/reduced motion/i)).toBeNull()
    expect(screen.getAllByRole('link', { name: /Enter the platform/ })[0].getAttribute('href')).toBe('/command')
  })

  it('plays the cinematic story under reduced motion too, calmly, without asking', async () => {
    systemReducedMotion(true)
    backend()
    renderLanding()
    expect(await screen.findByTestId('cinematic-story', {}, PAGE)).toBeTruthy()
    expect(screen.queryByText('Night: the grid carries the campus')).toBeNull()
    expect(screen.queryByRole('button', { name: /cinematic version|still version/i })).toBeNull()
  })
})
