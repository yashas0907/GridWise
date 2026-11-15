import { useId, useState, type ReactNode } from 'react'
import { ChangedIndicator } from './ChangedIndicator'
import { cn } from './cn'

export interface SliderFieldProps {
  label: string
  value: number
  onChange: (value: number) => void
  /** Interaction limits of this control (not the backend's validation limits). */
  min: number
  max: number
  step: number
  unit?: string
  /** One sentence on what the value means and what it changes. */
  description?: ReactNode
  /** The value in the selected base scenario; a different value is marked as changed. */
  baseValue?: number
  /** How a value is written next to the label and in the reset action, e.g. 800 -> "800 kWh". */
  format?: (value: number) => string
  /** A validation message for this control, from the Studio or from the backend. */
  error?: string
  className?: string
}

function decimalsOf(step: number): number {
  const text = String(step)
  return text.includes('.') ? text.split('.')[1].length : 0
}

/**
 * A range slider paired with a number field. Both edit the same value; typed values are kept
 * inside [min, max] and rounded to the step when the field is left or Enter is pressed.
 */
export function SliderField({
  label,
  value,
  onChange,
  min,
  max,
  step,
  unit,
  description,
  baseValue,
  format,
  error,
  className,
}: SliderFieldProps) {
  const id = useId()
  const decimals = decimalsOf(step)
  const show = format ?? ((v: number) => `${v.toFixed(decimals)}${unit ? ` ${unit}` : ''}`)
  // Text being typed; null shows the committed value (so the slider and resets stay in step).
  const [typing, setTyping] = useState<string | null>(null)
  const text = typing ?? value.toFixed(decimals)

  const changed = baseValue !== undefined && Math.abs(baseValue - value) > step / 1000
  const describedBy = [description ? `${id}-description` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined

  function commit(raw: string) {
    const parsed = Number(raw)
    setTyping(null)
    if (raw.trim() === '' || !Number.isFinite(parsed)) return
    const clamped = Math.min(max, Math.max(min, parsed))
    const rounded = Number((Math.round((clamped - min) / step) * step + min).toFixed(decimals))
    if (rounded !== value) onChange(rounded)
  }

  return (
    <div className={cn('min-w-0', className)} data-changed={changed || undefined}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label htmlFor={`${id}-number`} className="text-sm font-medium text-fg">
          {label}
        </label>
        {changed && baseValue !== undefined && (
          <ChangedIndicator label={label} baseText={show(baseValue)} onReset={() => onChange(baseValue)} />
        )}
      </div>
      <div className="mt-2 flex items-center gap-3">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(Number(event.target.value))}
          aria-label={`${label} slider`}
          aria-valuetext={show(value)}
          aria-describedby={describedBy}
          className="min-w-0 flex-1 accent-accent"
        />
        <div
          className={cn(
            'flex w-[7.5rem] shrink-0 items-center rounded-control border bg-ink-950 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-fg',
            error ? 'border-danger' : 'border-line-strong',
          )}
        >
          <input
            id={`${id}-number`}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={text}
            onChange={(event) => setTyping(event.target.value)}
            onBlur={(event) => commit(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit((event.target as HTMLInputElement).value)
            }}
            aria-describedby={describedBy}
            aria-invalid={error ? true : undefined}
            className="w-full min-w-0 bg-transparent px-2 py-1.5 text-right text-sm text-fg tabular outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          {unit && <span className="shrink-0 pr-2 text-xs text-fg-subtle">{unit}</span>}
        </div>
      </div>
      {description && (
        <p id={`${id}-description`} className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
          {description}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  )
}
