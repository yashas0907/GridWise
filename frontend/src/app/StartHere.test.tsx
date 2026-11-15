import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PerformanceKpis } from '../features/command-center/PerformanceKpis'
import { makeResilienceRun } from '../test/resilienceFixture'
import { StartHere } from './StartHere'

describe('Start here hint', () => {
  it('shows once per workspace and stays dismissed in this browser', () => {
    const { unmount } = render(<StartHere id="/twin" text="press Play." />)
    expect(screen.getByRole('complementary', { name: 'Start here' }).textContent).toBe('Start here: press Play.')
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss the start-here hint' }))
    expect(screen.queryByRole('complementary', { name: 'Start here' })).toBeNull()
    unmount()
    render(<StartHere id="/twin" text="press Play." />)
    expect(screen.queryByRole('complementary', { name: 'Start here' })).toBeNull()
    // Another workspace still shows its own hint.
    render(<StartHere id="/studio" text="press Run." />)
    expect(screen.getByRole('complementary', { name: 'Start here' })).toBeTruthy()
  })
})

describe('headline tiles', () => {
  it('lead with the bill and the peak; the other three are compact', () => {
    const { container } = render(<PerformanceKpis run={makeResilienceRun('normal')} />)
    const sizes = [...container.querySelectorAll('[data-size]')].map((tile) => [tile.textContent?.split(/\d|₹|—/)[0].trim(), tile.getAttribute('data-size')])
    expect(sizes.filter(([, size]) => size === 'lead')).toHaveLength(2)
    expect(sizes.filter(([, size]) => size === 'compact')).toHaveLength(3)
    expect(sizes[0][1]).toBe('lead')
    expect(sizes[1][1]).toBe('lead')
  })
})
