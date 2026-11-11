import { fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/errors'
import { ENERGY_COLORS, ENERGY_TOKENS, type EnergyKey } from '../domain/energy'
import {
  AssumptionBadge,
  ChartFrame,
  DeltaBadge,
  ErrorPanel,
  HourScrubber,
  KpiTile,
  ResilienceStatusPill,
  SegmentedControl,
  SolverStatusPill,
} from '.'

describe('DeltaBadge', () => {
  it('shows the direction of the value and colours by verdict, not by sign', () => {
    render(<DeltaBadge comparison={{ baseline: 467.79, absolute_change: -114.86, verdict: 'improved' }} />)
    const badge = screen.getByLabelText('−24.6%, better than baseline')
    expect(badge.className).toContain('text-emerald')
  })
  it('marks a value that went up and got worse', () => {
    render(<DeltaBadge comparison={{ baseline: 5161.7, absolute_change: 7.4, verdict: 'worsened' }} />)
    expect(screen.getByLabelText('+0.1%, worse than baseline').className).toContain('text-danger')
  })
  it('falls back to the absolute change when the baseline is zero', () => {
    render(
      <DeltaBadge
        comparison={{ baseline: 0, absolute_change: 12.5, verdict: 'worsened' }}
        formatAbsolute={(v) => `${v.toFixed(1)} kWh`}
      />,
    )
    expect(screen.getByLabelText('+12.5 kWh, worse than baseline')).toBeTruthy()
  })
})

describe('status pills', () => {
  it('labels every resilience status in plain language', () => {
    const { rerender } = render(<ResilienceStatusPill status="fully_served" />)
    expect(screen.getByText('Fully served')).toBeTruthy()
    rerender(<ResilienceStatusPill status="critical_load_at_risk" />)
    expect(screen.getByText('Critical load at risk').closest('span')?.className).toContain('text-danger')
  })
  it('never calls a time-limited solution optimal', () => {
    const { rerender } = render(<SolverStatusPill status="optimal" />)
    expect(screen.getByText('Proven optimal')).toBeTruthy()
    rerender(<SolverStatusPill status="time_limit_feasible" />)
    expect(screen.getByText('Feasible, not proven optimal')).toBeTruthy()
    expect(screen.queryByText('Proven optimal')).toBeNull()
  })
})

describe('KpiTile', () => {
  it('shows an awaiting state instead of a number when there is no value', () => {
    render(<KpiTile label="Peak grid demand" value={null} unit="kW" caption="Run the optimizer to see this." />)
    expect(screen.getByText('—')).toBeTruthy()
    expect(screen.queryByText('kW')).toBeNull()
    expect(screen.getByText('Run the optimizer to see this.')).toBeTruthy()
  })
  it('shows the value, unit and delta when there is one', () => {
    render(<KpiTile label="Peak grid demand" value="352.9" unit="kW" delta={<span>delta</span>} />)
    expect(screen.getByText('352.9')).toBeTruthy()
    expect(screen.getByText('kW')).toBeTruthy()
    expect(screen.getByText('delta')).toBeTruthy()
  })
})

describe('AssumptionBadge', () => {
  it('describes the assumption to assistive technology', () => {
    render(<AssumptionBadge title="Battery wear cost" description="Not a verified market price." />)
    const button = screen.getByRole('button', { name: 'Assumption' })
    const tooltip = screen.getByRole('tooltip', { hidden: true })
    expect(button.getAttribute('aria-describedby')).toBe(tooltip.id)
    expect(tooltip.textContent).toContain('Not a verified market price.')
  })
})

describe('ErrorPanel', () => {
  it('shows the kind, message, field errors and diagnostics, and offers a retry', () => {
    const onRetry = vi.fn()
    const error = new ApiError({
      kind: 'infeasible',
      message: 'The scenario is infeasible.',
      fieldErrors: [{ path: 'scenario.grid', message: 'Too low' }],
      diagnostics: ['Hour 18: grid outage.'],
    })
    render(<ErrorPanel error={error} onRetry={onRetry} />)
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('No feasible schedule')).toBeTruthy()
    expect(screen.getByText('scenario.grid')).toBeTruthy()
    expect(screen.getByText('Hour 18: grid outage.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
  it('handles non-API errors', () => {
    render(<ErrorPanel error={new Error('boom')} />)
    expect(screen.getByText('Something went wrong')).toBeTruthy()
    expect(screen.getByText('boom')).toBeTruthy()
  })
})

describe('ChartFrame', () => {
  it('replaces the chart with an error, a skeleton or an empty state', () => {
    const { rerender } = render(
      <ChartFrame title="Chart" error={new Error('No data')}>
        <p>chart</p>
      </ChartFrame>,
    )
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.queryByText('chart')).toBeNull()

    rerender(<ChartFrame title="Chart" loading><p>chart</p></ChartFrame>)
    expect(screen.getByRole('figure').getAttribute('aria-busy')).toBe('true')
    expect(screen.queryByText('chart')).toBeNull()

    rerender(<ChartFrame title="Chart" empty={{ title: 'Nothing yet' }}><p>chart</p></ChartFrame>)
    expect(screen.getByText('Nothing yet')).toBeTruthy()

    rerender(<ChartFrame title="Chart" legend={[{ label: 'Solar', color: '#fbbf24' }]}><p>chart</p></ChartFrame>)
    expect(screen.getByText('chart')).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Legend' }).textContent).toContain('Solar')
  })
})

function ControlledSegments() {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a')
  return (
    <SegmentedControl
      label="View"
      value={value}
      onChange={setValue}
      options={[
        { value: 'a', label: 'Alpha' },
        { value: 'b', label: 'Beta' },
        { value: 'c', label: 'Gamma' },
      ]}
    />
  )
}

describe('SegmentedControl', () => {
  it('works as a radio group with click and arrow keys', () => {
    render(<ControlledSegments />)
    const alpha = screen.getByRole('radio', { name: 'Alpha' })
    expect(alpha.getAttribute('aria-checked')).toBe('true')
    expect(alpha.tabIndex).toBe(0)
    fireEvent.click(screen.getByRole('radio', { name: 'Gamma' }))
    expect(screen.getByRole('radio', { name: 'Gamma' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Gamma' }), { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: 'Alpha' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Beta' }).tabIndex).toBe(-1)
  })
})

function ControlledScrubber() {
  const [hour, setHour] = useState(0)
  return <HourScrubber hour={hour} onChange={setHour} markedHours={[18, 19]} />
}

describe('HourScrubber', () => {
  it('moves by step buttons and the slider, and stays inside the day', () => {
    render(<ControlledScrubber />)
    expect(screen.getByRole('button', { name: 'Previous hour' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'Next hour' }))
    expect(screen.getByText('01:00–02:00')).toBeTruthy()
    const slider = screen.getByRole('slider', { name: 'Hour of day' })
    fireEvent.change(slider, { target: { value: '23' } })
    expect(slider.getAttribute('aria-valuetext')).toBe('23:00–24:00')
    expect(screen.getByRole('button', { name: 'Next hour' })).toHaveProperty('disabled', true)
  })
})

// Read the stylesheet itself: Vitest blanks CSS imports (css: false), even with ?raw.
// Resolved from the project root because import.meta.url is not a file URL under jsdom.
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

describe('design tokens', () => {
  it('keep the chart palette identical to the CSS energy tokens', () => {
    for (const key of Object.keys(ENERGY_COLORS) as EnergyKey[]) {
      const match = new RegExp(`${ENERGY_TOKENS[key]}:\\s*(#[0-9a-fA-F]{6})`).exec(css)
      expect(match?.[1]?.toLowerCase(), key).toBe(ENERGY_COLORS[key])
    }
  })
})
