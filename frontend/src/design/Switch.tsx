import { useId, type ReactNode } from 'react'
import { ChangedIndicator } from './ChangedIndicator'
import { cn } from './cn'

interface SwitchProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  description?: ReactNode
  /** The value in the selected base scenario; a different value is marked as changed. */
  baseValue?: boolean
  onText?: string
  offText?: string
  className?: string
}

/** An on/off setting, announced as a switch. */
export function Switch({ label, checked, onChange, description, baseValue, onText = 'On', offText = 'Off', className }: SwitchProps) {
  const id = useId()
  const changed = baseValue !== undefined && baseValue !== checked
  return (
    <div className={cn('min-w-0', className)} data-changed={changed || undefined}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <span id={`${id}-label`} className="text-sm font-medium text-fg">
            {label}
          </span>
          {changed && baseValue !== undefined && (
            <ChangedIndicator
              className="ml-2"
              label={label}
              baseText={baseValue ? onText : offText}
              onReset={() => onChange(baseValue)}
            />
          )}
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          aria-labelledby={`${id}-label`}
          aria-describedby={description ? `${id}-description` : undefined}
          onClick={() => onChange(!checked)}
          className={cn(
            'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150',
            checked ? 'border-accent/60 bg-accent/30' : 'border-line-strong bg-surface-700',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'inline-block size-4 rounded-full transition-transform duration-150',
              checked ? 'translate-x-6 bg-accent' : 'translate-x-1 bg-fg-muted',
            )}
          />
          <span className="sr-only">{checked ? onText : offText}</span>
        </button>
      </div>
      {description && (
        <p id={`${id}-description`} className="mt-1.5 text-xs leading-relaxed text-fg-subtle">
          {description}
        </p>
      )}
    </div>
  )
}
