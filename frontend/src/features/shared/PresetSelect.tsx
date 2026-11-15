import { useId } from 'react'
import type { PresetId, PresetSummary } from '../../api/types'
import { cn } from '../../design'
import { presetFacts } from '../../domain/resilience'

interface PresetSelectProps {
  presets: PresetSummary[]
  value: PresetId
  onChange: (id: PresetId) => void
  /** Show the outage and solar facts of the selected preset under the menu. */
  showFacts?: boolean
  className?: string
}

/** The backend presets as a native menu: compact, keyboard-friendly and readable on a phone. */
export function PresetSelect({ presets, value, onChange, showFacts = true, className }: PresetSelectProps) {
  const id = useId()
  const summary = presets.find((preset) => preset.id === value)
  const facts = summary ? presetFacts(summary) : null
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-medium text-fg-muted">
        Scenario
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value as PresetId)}
        className="mt-1.5 w-full max-w-md rounded-control border border-line-strong bg-ink-950 px-3 py-2 text-sm text-fg"
      >
        {presets.map((preset) => (
          <option key={preset.id} value={preset.id}>
            {preset.name}
          </option>
        ))}
      </select>
      {showFacts && facts && summary && (
        <p className="mt-2 text-xs text-fg-subtle">
          <span className={cn(summary.outage_hours.length > 0 && 'text-danger')}>{facts.outage}</span>
          {' · '}
          <span className={cn(facts.solar !== 'Solar as forecast' && 'text-warning')}>{facts.solar}</span>
        </p>
      )}
    </div>
  )
}
