import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { formatHour, formatHourRange, formatHourSpans } from '../domain/format'
import { ChangedIndicator } from './ChangedIndicator'
import { cn } from './cn'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

interface HourSelectorProps {
  label: string
  /** Selected hours, 0-23. */
  value: readonly number[]
  onChange: (hours: number[]) => void
  /** What a selected hour means, e.g. "grid outage". */
  selectedMeaning: string
  tone?: 'danger' | 'warning'
  description?: ReactNode
  /** The hours selected in the base scenario; a different selection is marked as changed. */
  baseValue?: readonly number[]
  className?: string
}

const same = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && [...a].sort((x, y) => x - y).every((hour, index) => hour === [...b].sort((x, y) => x - y)[index])

/**
 * Twenty-four hourly toggles. One tab stop: arrow keys move between hours, Home/End jump,
 * Space or Enter toggles the focused hour.
 */
export function HourSelector({ label, value, onChange, selectedMeaning, tone = 'danger', description, baseValue, className }: HourSelectorProps) {
  const id = useId()
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const selected = new Set(value)
  const changed = baseValue !== undefined && !same(value, baseValue)
  const summary = value.length === 0 ? 'none' : formatHourSpans([...value])

  function toggle(hour: number) {
    const next = new Set(selected)
    if (next.has(hour)) next.delete(hour)
    else next.add(hour)
    onChange([...next].sort((a, b) => a - b))
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, hour: number) {
    const moves: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    let target: number | null = null
    if (event.key in moves) target = (hour + moves[event.key] + 24) % 24
    else if (event.key === 'Home') target = 0
    else if (event.key === 'End') target = 23
    if (target === null) return
    event.preventDefault()
    refs.current[target]?.focus()
  }

  // The roving tab stop sits on the first selected hour, or on 00:00.
  const tabStop = value.length > 0 ? Math.min(...value) : 0

  return (
    <div className={cn('min-w-0', className)} data-changed={changed || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span id={`${id}-label`} className="text-sm font-medium text-fg">
          {label}
        </span>
        {changed && baseValue !== undefined && (
          <ChangedIndicator
            label={label}
            baseText={baseValue.length === 0 ? 'none' : formatHourSpans([...baseValue])}
            onReset={() => onChange([...baseValue])}
          />
        )}
      </div>
      <div
        role="group"
        aria-labelledby={`${id}-label`}
        aria-describedby={description ? `${id}-description` : undefined}
        className="mt-2 grid grid-cols-8 gap-1 sm:grid-cols-12"
      >
        {HOURS.map((hour) => {
          const on = selected.has(hour)
          return (
            <button
              key={hour}
              ref={(element) => {
                refs.current[hour] = element
              }}
              type="button"
              aria-pressed={on}
              aria-label={`${formatHourRange(hour)}${on ? `, ${selectedMeaning}` : ''}`}
              tabIndex={hour === tabStop ? 0 : -1}
              onClick={() => toggle(hour)}
              onKeyDown={(event) => onKeyDown(event, hour)}
              className={cn(
                'h-8 min-w-0 rounded-[4px] border text-[10px] tabular transition-colors duration-100',
                on
                  ? tone === 'danger'
                    ? 'border-danger/60 bg-danger/25 text-fg'
                    : 'border-warning/60 bg-warning/20 text-fg'
                  : 'border-line bg-surface-800 text-fg-subtle hover:border-line-strong hover:text-fg-muted',
              )}
            >
              {String(hour).padStart(2, '0')}
            </button>
          )
        })}
      </div>
      <p className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-xs text-fg-subtle">
        <span>
          Selected: <span className="text-fg-muted tabular">{summary}</span>
        </span>
        <span aria-hidden className="hidden tabular sm:inline">
          {formatHour(0)}–{formatHour(24)}
        </span>
      </p>
      {description && (
        <p id={`${id}-description`} className="mt-1 text-xs leading-relaxed text-fg-subtle">
          {description}
        </p>
      )}
    </div>
  )
}
