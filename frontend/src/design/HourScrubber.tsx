import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useId } from 'react'
import { formatHour, formatHourRange } from '../domain/format'
import { cn } from './cn'

interface HourScrubberProps {
  hour: number
  onChange: (hour: number) => void
  /** Hours to mark under the track, e.g. grid outages. */
  markedHours?: readonly number[]
  markedLabel?: string
  label?: string
  className?: string
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/** Picks one hour of the day (0-23). Works with pointer, arrow keys, Home/End and the step buttons. */
export function HourScrubber({
  hour,
  onChange,
  markedHours = [],
  markedLabel = 'Marked hours',
  label = 'Hour of day',
  className,
}: HourScrubberProps) {
  const id = useId()
  const marked = new Set(markedHours)
  const clamp = (value: number) => Math.min(23, Math.max(0, value))

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <button
        type="button"
        aria-label="Previous hour"
        disabled={hour <= 0}
        onClick={() => onChange(clamp(hour - 1))}
        className="touch-square rounded-control border border-control p-1 text-fg-muted hover:text-fg disabled:opacity-40"
      >
        <ChevronLeft aria-hidden size={16} />
      </button>

      <div className="min-w-0 flex-1">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <input
          id={id}
          type="range"
          min={0}
          max={23}
          step={1}
          value={hour}
          aria-valuetext={formatHourRange(hour)}
          onChange={(event) => onChange(clamp(Number(event.target.value)))}
          className="block w-full accent-accent"
        />
        <div aria-hidden className="mt-1 grid grid-cols-24 gap-px">
          {HOURS.map((h) => (
            <span
              key={h}
              className={cn('h-1 rounded-full', marked.has(h) ? 'bg-danger/70' : 'bg-transparent')}
              title={marked.has(h) ? `${markedLabel}: ${formatHourRange(h)}` : undefined}
            />
          ))}
        </div>
        <div aria-hidden className="mt-0.5 flex justify-between text-[11px] text-fg-subtle tabular">
          {/* On phones the track is too short for five labels; keep the two ends. */}
          <span>{formatHour(0)}</span>
          <span className="hidden sm:inline">{formatHour(6)}</span>
          <span className="hidden sm:inline">{formatHour(12)}</span>
          <span className="hidden sm:inline">{formatHour(18)}</span>
          <span>{formatHour(24)}</span>
        </div>
      </div>

      <button
        type="button"
        aria-label="Next hour"
        disabled={hour >= 23}
        onClick={() => onChange(clamp(hour + 1))}
        className="touch-square rounded-control border border-control p-1 text-fg-muted hover:text-fg disabled:opacity-40"
      >
        <ChevronRight aria-hidden size={16} />
      </button>

      <output htmlFor={id} className="w-[92px] shrink-0 text-right text-sm font-medium text-fg tabular">
        {formatHourRange(hour)}
      </output>
    </div>
  )
}
