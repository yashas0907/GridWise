import { HourSelector, SliderField, Switch } from '../../design'
import { formatHour, formatNumber } from '../../domain/format'
import type { ControlSpec, StudioControls } from './studioModel'

interface ControlFieldProps {
  spec: ControlSpec
  value: StudioControls[ControlSpec['key']]
  baseValue: StudioControls[ControlSpec['key']]
  error?: string
  onChange: (value: StudioControls[ControlSpec['key']]) => void
}

/** Percent controls edit a 0-1 fraction through a 0-100 slider without floating-point drift. */
const toPercent = (fraction: number) => Math.round(fraction * 100 * 1000) / 1000
const toFraction = (percent: number) => Math.round(percent * 10) / 1000

/** One Studio control, rendered from its spec. */
export function ControlField({ spec, value, baseValue, error, onChange }: ControlFieldProps) {
  if (spec.kind === 'bool') {
    return (
      <Switch
        label={spec.label}
        checked={value as boolean}
        baseValue={baseValue as boolean}
        onChange={onChange}
        onText={spec.onText}
        offText={spec.offText}
        description={spec.description}
      />
    )
  }
  if (spec.kind === 'hours') {
    return (
      <div>
        <HourSelector
          label={spec.label}
          value={value as number[]}
          baseValue={baseValue as number[]}
          onChange={onChange}
          selectedMeaning={spec.selectedMeaning}
          tone={spec.tone}
          description={spec.description}
        />
        {error && (
          <p role="alert" className="mt-1.5 text-xs text-danger">
            {error}
          </p>
        )}
      </div>
    )
  }
  if (spec.percent) {
    return (
      <SliderField
        label={spec.label}
        value={toPercent(value as number)}
        baseValue={toPercent(baseValue as number)}
        onChange={(percent) => onChange(toFraction(percent))}
        min={toPercent(spec.min)}
        max={toPercent(spec.max)}
        step={toPercent(spec.step)}
        unit="%"
        format={(percent) => `${formatNumber(percent, spec.step < 0.05 ? 1 : 0)}%`}
        description={spec.description}
        error={error}
      />
    )
  }
  const format =
    spec.unit === 'h'
      ? (hour: number) => formatHour(hour)
      : spec.unit === '×'
        ? (factor: number) => `${formatNumber(factor, 2)}×`
        : undefined
  return (
    <SliderField
      label={spec.label}
      value={value as number}
      baseValue={baseValue as number}
      onChange={onChange}
      min={spec.min}
      max={spec.max}
      step={spec.step}
      unit={spec.unit === 'h' ? undefined : spec.unit}
      format={format}
      description={spec.description}
      error={error}
    />
  )
}
