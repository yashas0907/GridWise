import { RotateCcw } from 'lucide-react'
import { cn } from './cn'

interface ChangedIndicatorProps {
  /** The base value as it should be read aloud and shown, e.g. "800 kWh". */
  baseText: string
  /** Restores the base value. Omit to show the marker without a reset action. */
  onReset?: () => void
  label: string
  className?: string
}

/**
 * Marks a control whose value differs from the selected base scenario, and offers to put the
 * base value back.
 */
export function ChangedIndicator({ baseText, onReset, label, className }: ChangedIndicatorProps) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <span className="inline-flex items-center gap-1 rounded-full bg-accent/10 px-1.5 py-0.5 text-[11px] font-medium text-accent" title={`Base: ${baseText}`}>
        <span aria-hidden className="size-1.5 rounded-full bg-accent" />
        Changed
        <span className="sr-only">, base value {baseText}</span>
      </span>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1 rounded-control px-1 py-0.5 text-[11px] text-fg-subtle transition-colors hover:text-fg"
          aria-label={`Reset ${label} to ${baseText}`}
        >
          <RotateCcw aria-hidden size={11} />
          {baseText}
        </button>
      )}
    </span>
  )
}
