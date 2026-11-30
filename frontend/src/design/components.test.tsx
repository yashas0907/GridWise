import { fireEvent, render, screen, within } from '@testing-library/react'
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
  isNegligibleChange,
  ErrorPanel,
  HourScrubber,
  HourSelector,
  KpiTile,
  ResilienceStatusPill,
  SegmentedControl,
  SliderField,
  SolverStatusPill,
  Switch,
} from '.'

describe('DeltaBadge', () => {
  it('shows the direction of the value and colours by verdict, not by sign', () => {
    render(<DeltaBadge comparison={{ baseline: 467.79, absolute_change: -114.86, verdict: 'improved' }} />)
    const badge = screen.getByLabelText('−24.6%, better than without GridWise')
    expect(badge.className).toContain('text-emerald')
  })
  it('marks a value that went up and got worse', () => {
    render(<DeltaBadge comparison={{ baseline: 5161.7, absolute_change: 7.4, verdict: 'worsened' }} />)
    expect(screen.getByLabelText('+0.1%, worse than without GridWise').className).toContain('text-danger')
  })
  it('falls back to the absolute change when the baseline is zero', () => {
    render(
      <DeltaBadge
        comparison={{ baseline: 0, absolute_change: 12.5, verdict: 'worsened' }}
        formatAbsolute={(v) => `${v.toFixed(1)} kWh`}
      />,
    )
    expect(screen.getByLabelText('+12.5 kWh, worse than without GridWise')).toBeTruthy()
  })

  it('shows solver noise as "Same", never as an improvement (preset E peak: 470.0 kW, −0.000001 kW)', () => {
    render(<DeltaBadge comparison={{ baseline: 470, absolute_change: -0.000001, verdict: 'improved' }} />)
    const badge = screen.getByLabelText('Same as without GridWise')
    expect(badge.textContent).toBe('Same')
    expect(badge.className).not.toContain('text-emerald')
    expect(badge.dataset.verdict).toBe('unchanged')
    expect(screen.queryByLabelText(/better than without GridWise/)).toBeNull()
  })

  it('treats exactly zero and changes below display precision as "Same", but keeps real small changes', () => {
    const { rerender } = render(<DeltaBadge comparison={{ baseline: 100, absolute_change: 0, verdict: 'unchanged' }} />)
    expect(screen.getByText('Same')).toBeTruthy()
    // 0.04% rounds to 0.0%: not a visible change.
    rerender(<DeltaBadge comparison={{ baseline: 100, absolute_change: 0.04, verdict: 'worsened' }} />)
    expect(screen.getByLabelText('Same as without GridWise')).toBeTruthy()
    // 0.05% rounds to 0.1%: shown, with the backend's verdict.
    rerender(<DeltaBadge comparison={{ baseline: 100, absolute_change: 0.05, verdict: 'worsened' }} />)
    expect(screen.getByLabelText('+0.1%, worse than without GridWise').className).toContain('text-danger')
    rerender(<DeltaBadge comparison={{ baseline: 100, absolute_change: -0.06, verdict: 'improved' }} />)
    expect(screen.getByLabelText('−0.1%, better than without GridWise').className).toContain('text-emerald')
  })

  it('keeps percentage points for a value that is already a percentage', () => {
    const pp = (v: number) => `${v.toFixed(1)} pp`
    const { rerender } = render(
      <DeltaBadge display="absolute" formatAbsolute={pp} comparison={{ baseline: 30.1, absolute_change: -1.02, verdict: 'worsened' }} />,
    )
    expect(screen.getByLabelText('−1.0 pp, worse than without GridWise')).toBeTruthy()
    rerender(<DeltaBadge display="absolute" formatAbsolute={pp} comparison={{ baseline: 30.1, absolute_change: 0.02, verdict: 'improved' }} />)
    expect(screen.getByLabelText('Same as without GridWise')).toBeTruthy()
    // "0.5 pp" is not zero, even though it starts with "0".
    rerender(<DeltaBadge display="absolute" formatAbsolute={pp} comparison={{ baseline: 30.1, absolute_change: 0.5, verdict: 'improved' }} />)
    expect(screen.getByLabelText('+0.5 pp, better than without GridWise')).toBeTruthy()
  })
})

describe('isNegligibleChange', () => {
  it('judges at display precision, in the unit actually shown', () => {
    expect(isNegligibleChange({ baseline: 470, absolute_change: -0.000001 })).toBe(true)
    expect(isNegligibleChange({ baseline: 467.79, absolute_change: -114.86 })).toBe(false)
    expect(isNegligibleChange({ baseline: 0, absolute_change: 0.3 }, 'percent', (v) => `${v.toFixed(1)} kWh`)).toBe(false)
    expect(isNegligibleChange({ baseline: 0, absolute_change: 0.01 }, 'percent', (v) => `${v.toFixed(1)} kWh`)).toBe(true)
    expect(isNegligibleChange({ baseline: 5, absolute_change: 0.4 }, 'absolute', (v) => `₹${v.toFixed(0)}`)).toBe(true)
    expect(isNegligibleChange({ baseline: 5, absolute_change: Number.NaN })).toBe(true)
  })
})

describe('status pills', () => {
  it('labels every resilience status in plain language', () => {
    const { rerender } = render(<ResilienceStatusPill status="fully_served" />)
    expect(screen.getByText('Everything powered')).toBeTruthy()
    rerender(<ResilienceStatusPill status="critical_load_at_risk" />)
    expect(screen.getByText('Essentials at risk').closest('span')?.className).toContain('text-danger')
  })
  it('never calls a time-limited solution optimal', () => {
    const { rerender } = render(<SolverStatusPill status="optimal" />)
    expect(screen.getByText('Best plan (proven)')).toBeTruthy()
    rerender(<SolverStatusPill status="time_limit_feasible" />)
    expect(screen.getByText('Good plan, not proven best')).toBeTruthy()
    expect(screen.queryByText('Best plan (proven)')).toBeNull()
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
  it('draw the chart palette from the CSS energy tokens, defined for every theme', () => {
    for (const key of Object.keys(ENERGY_COLORS) as EnergyKey[]) {
      expect(ENERGY_COLORS[key], key).toBe(`var(${ENERGY_TOKENS[key]})`)
      // Light (@theme) defines it, and so does the night block shared by dark and the viewport.
      const definitions = css.match(new RegExp(`${ENERGY_TOKENS[key]}:\\s*#[0-9a-fA-F]{6}`, 'g')) ?? []
      expect(definitions.length, key).toBeGreaterThanOrEqual(2)
    }
  })
})

describe('SliderField', () => {
  function setup(value = 800) {
    const onChange = vi.fn()
    render(
      <SliderField label="Battery capacity" value={value} baseValue={800} onChange={onChange} min={50} max={3200} step={50} unit="kWh" description="Energy the battery can hold." />,
    )
    return onChange
  }

  it('pairs a labelled number field with a slider, both describing the value', () => {
    setup()
    const field = screen.getByLabelText('Battery capacity') as HTMLInputElement
    expect(field.value).toBe('800')
    expect(screen.getByRole('slider', { name: 'Battery capacity slider' }).getAttribute('aria-valuetext')).toBe('800 kWh')
    expect(field.getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.queryByText('Changed')).toBeNull()
  })

  it('clamps typed values to the range and rounds them to the step on Enter or blur', () => {
    const onChange = setup()
    const field = screen.getByLabelText('Battery capacity')
    fireEvent.change(field, { target: { value: '99999' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(3200)
    fireEvent.change(field, { target: { value: '1234' } })
    fireEvent.blur(field)
    expect(onChange).toHaveBeenLastCalledWith(1250)
    onChange.mockClear()
    fireEvent.change(field, { target: { value: 'abc' } })
    fireEvent.blur(field)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('marks a value that differs from the base and resets it', () => {
    const onChange = setup(1200)
    expect(screen.getByText('Changed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset Battery capacity to 800 kWh' }))
    expect(onChange).toHaveBeenCalledWith(800)
  })

  it('shows an error as an alert and marks the field invalid', () => {
    render(<SliderField label="Grid limit" value={100} onChange={() => {}} min={100} max={1500} step={10} error="Too low." />)
    expect(screen.getByRole('alert').textContent).toBe('Too low.')
    expect(screen.getByLabelText('Grid limit').getAttribute('aria-invalid')).toBe('true')
  })
})

describe('Switch', () => {
  it('is a labelled switch that toggles and shows a change from the base', () => {
    const onChange = vi.fn()
    const { rerender } = render(<Switch label="Allow load shedding" checked={false} baseValue={false} onChange={onChange} />)
    const control = screen.getByRole('switch', { name: 'Allow load shedding' })
    expect(control.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(control)
    expect(onChange).toHaveBeenCalledWith(true)
    rerender(<Switch label="Allow load shedding" checked baseValue={false} onChange={onChange} onText="Allowed" offText="Not allowed" />)
    expect(screen.getByText('Changed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset Allow load shedding to Not allowed' }))
    expect(onChange).toHaveBeenLastCalledWith(false)
  })
})

describe('HourSelector', () => {
  it('offers 24 labelled toggles with one tab stop and arrow-key movement', () => {
    const onChange = vi.fn()
    render(<HourSelector label="Grid outage hours" value={[18, 19]} baseValue={[]} onChange={onChange} selectedMeaning="grid outage" />)
    const group = screen.getByRole('group', { name: 'Grid outage hours' })
    const buttons = within(group).getAllByRole('button')
    expect(buttons).toHaveLength(24)
    expect(buttons.filter((b) => b.getAttribute('tabindex') === '0')).toHaveLength(1)
    const focused = within(group).getByRole('button', { name: '18:00–19:00, grid outage' })
    expect(focused.getAttribute('tabindex')).toBe('0')
    focused.focus()
    fireEvent.keyDown(focused, { key: 'ArrowRight' })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('19:00–20:00, grid outage')
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' })
    expect(document.activeElement?.getAttribute('aria-label')).toBe('23:00–24:00')
    fireEvent.click(document.activeElement as Element)
    expect(onChange).toHaveBeenCalledWith([18, 19, 23])
    expect(screen.getByText('18:00–20:00')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset Grid outage hours to none' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })
})
