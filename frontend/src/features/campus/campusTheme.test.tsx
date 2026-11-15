import { act, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyTheme } from '../../app/theme'
import { CampusThemeContext, lightCampusColor, paintFor, usePaint } from './campusTheme'

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
}

afterEach(() => applyTheme('light'))

describe('campus theme colours', () => {
  it('leaves the dark campus exactly as designed', () => {
    const paint = paintFor('dark')
    for (const hex of ['#271927', '#57bdb2', '#f2b544', '#ff5468']) expect(paint(hex)).toBe(hex)
  })

  it('maps energy and status colours to their light-campus variants', () => {
    expect(lightCampusColor('#57bdb2')).toBe('#0e877b') // grid
    expect(lightCampusColor('#f2b544')).toBe('#c98a12') // solar
    expect(lightCampusColor('#a98bf2')).toBe('#6a4bd0') // battery
    expect(lightCampusColor('#ff5468')).toBe('#d02a46') // outage
    expect(lightCampusColor('#f5ede3')).toBe('#3a2d3d') // ivory bus becomes ink on a light site
  })

  it('turns the night site light, keeping buildings darker than the ground they stand on', () => {
    const ground = lightCampusColor('#271927')
    const facade = lightCampusColor('#4a354a')
    expect(lum(ground)).toBeGreaterThan(0.5)
    expect(lum(facade)).toBeLessThan(lum(ground))
  })
})

function Probe() {
  const paint = usePaint()
  return <span data-testid="probe">{paint('#57bdb2')}</span>
}

describe('usePaint', () => {
  it('follows a live theme switch without remounting', () => {
    applyTheme('dark')
    render(<Probe />)
    const el = screen.getByTestId('probe')
    expect(el.textContent).toBe('#57bdb2')
    act(() => applyTheme('light'))
    expect(screen.getByTestId('probe')).toBe(el)
    expect(el.textContent).toBe('#0e877b')
    act(() => applyTheme('dark'))
    expect(el.textContent).toBe('#57bdb2')
  })

  it('keeps the landing campus at night whatever the app theme', () => {
    applyTheme('light')
    render(
      <CampusThemeContext.Provider value="dark">
        <Probe />
      </CampusThemeContext.Provider>,
    )
    expect(screen.getByTestId('probe').textContent).toBe('#57bdb2')
  })
})
