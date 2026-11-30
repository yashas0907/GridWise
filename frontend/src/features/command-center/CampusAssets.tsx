import type { ReactNode } from 'react'
import type { CampusScenario } from '../../api/types'
import { AssumptionBadge } from '../../design'
import { formatEnergy, formatHour, formatInr, formatPower, formatRatio } from '../../domain/format'

/** One label and value in a definition list. */
export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <dt className="text-sm text-fg-muted">{label}</dt>
      <dd className="text-right text-sm text-fg tabular">{children}</dd>
    </div>
  )
}

/** The scenario's physical and billing inputs, as the backend returned them. */
export function CampusAssets({ scenario }: { scenario: CampusScenario }) {
  const battery = scenario.battery
  const ev = scenario.ev
  const solarPeak = Math.max(...scenario.solar_generation_kw)
  const roundTrip = (battery?.charge_efficiency ?? 1) * (battery?.discharge_efficiency ?? 1)
  return (
    <dl className="divide-y divide-line">
      <DetailRow label="Solar panels, at their best">{formatPower(solarPeak)}</DetailRow>
      <DetailRow label="Battery">
        {formatEnergy(battery?.capacity_kwh, 0)}, {formatPower(battery?.max_discharge_kw, 0)}
      </DetailRow>
      <DetailRow label="Battery energy kept after a fill and use">{formatRatio(roundTrip)}</DetailRow>
      <DetailRow label="Battery wear and tear">
        <span className="inline-flex items-center gap-2">
          {formatInr(battery?.wear_cost_inr_per_kwh, 0)} per kWh through the battery
          <AssumptionBadge align="end" title="Battery wear and tear" description="An assumed cost, not a real market price. Half is counted when energy goes in, half when it comes out." />
        </span>
      </DetailRow>
      <DetailRow label="Electric cars">
        {formatEnergy(ev?.required_energy_kwh, 0)} between {formatHour(ev?.available_from_hour)} and{' '}
        {formatHour(ev?.deadline_hour)}
      </DetailRow>
      <DetailRow label="Most the grid can supply">{formatPower(scenario.grid?.max_import_kw, 0)}</DetailRow>
      <DetailRow label="Peak charge">
        <span className="inline-flex items-center gap-2">
          {formatInr(scenario.billing?.demand_charge_inr_per_kw, 0)} per kW of the day’s peak
          <AssumptionBadge align="end" title="Peak charge" description="An assumed daily charge for the highest grid use, not a real utility price." />
        </span>
      </DetailRow>
    </dl>
  )
}
