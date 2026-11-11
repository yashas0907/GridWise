import { describe, expect, it } from 'vitest'
import {
  EMPTY,
  formatDuration,
  formatEnergy,
  formatHour,
  formatHourRange,
  formatHourSpans,
  formatInr,
  formatNumber,
  formatPercent,
  formatPower,
  formatRatio,
  formatSignedPercent,
} from './format'

describe('formatInr', () => {
  it('uses Indian digit grouping', () => {
    expect(formatInr(175140)).toBe('₹1,75,140')
    expect(formatInr(63179.289)).toBe('₹63,179')
    expect(formatInr(12345678)).toBe('₹1,23,45,678')
  })
  it('supports decimals and negative values with a real minus sign', () => {
    expect(formatInr(7.2, 2)).toBe('₹7.20')
    expect(formatInr(-1883.089)).toBe('−₹1,883')
  })
  it('never prints NaN, undefined or a negative zero', () => {
    expect(formatInr(null)).toBe(EMPTY)
    expect(formatInr(undefined)).toBe(EMPTY)
    expect(formatInr(Number.NaN)).toBe(EMPTY)
    expect(formatInr(-0.0001)).toBe('₹0')
  })
})

describe('power, energy and plain numbers', () => {
  it('hides solver noise behind a fixed precision', () => {
    expect(formatEnergy(128.720001)).toBe('128.7 kWh')
    expect(formatPower(352.93)).toBe('352.9 kW')
    expect(formatPower(400.04999)).toBe('400.0 kW')
  })
  it('groups large numbers and handles bad input', () => {
    expect(formatNumber(10145.2)).toBe('10,145.2')
    expect(formatEnergy(2519.16, 0)).toBe('2,519 kWh')
    expect(formatPower(Number.POSITIVE_INFINITY)).toBe(EMPTY)
    expect(formatNumber(-0.04)).toBe('0.0')
  })
})

describe('percentages', () => {
  it('formats 0-100 values and 0-1 ratios', () => {
    expect(formatPercent(96.28701230258888)).toBe('96.3%')
    expect(formatPercent(100)).toBe('100.0%')
    expect(formatRatio(0.301)).toBe('30.1%')
    expect(formatPercent(null)).toBe(EMPTY)
  })
  it('signs changes with + and a real minus, and shows zero unsigned', () => {
    expect(formatSignedPercent(24.55)).toBe('+24.6%')
    expect(formatSignedPercent(-2.98)).toBe('−3.0%')
    expect(formatSignedPercent(-0.01)).toBe('0.0%')
  })
})

describe('hours', () => {
  it('formats hour starts and one-hour slots', () => {
    expect(formatHour(0)).toBe('00:00')
    expect(formatHour(14)).toBe('14:00')
    expect(formatHour(24)).toBe('24:00')
    expect(formatHourRange(23)).toBe('23:00–24:00')
  })
  it('rejects hours outside the day', () => {
    expect(formatHour(25)).toBe(EMPTY)
    expect(formatHourRange(24)).toBe(EMPTY)
    expect(formatHour(1.5)).toBe(EMPTY)
  })
  it('compresses hour lists into spans', () => {
    expect(formatHourSpans([14, 15, 16, 17, 18, 19, 20, 21])).toBe('14:00–22:00')
    expect(formatHourSpans([20, 18, 19, 2])).toBe('02:00–03:00, 18:00–21:00')
    expect(formatHourSpans([])).toBe('none')
  })
})

describe('formatDuration', () => {
  it('uses ms below a second and seconds above', () => {
    expect(formatDuration(52.4)).toBe('52 ms')
    expect(formatDuration(0.3)).toBe('<1 ms')
    expect(formatDuration(1240)).toBe('1.24 s')
    expect(formatDuration(-5)).toBe(EMPTY)
  })
})
