import { BatteryCharging, Network, PlugZap, Zap } from 'lucide-react'
import { Panel } from '../../design'
import { PlannedWorkspace } from '../shared/PlannedWorkspace'
import { FlowSchematic } from './FlowSchematic'

export function DigitalTwinPage() {
  return (
    <PlannedWorkspace
      path="/twin"
      phase="Phase 4.2"
      capabilities={[
        {
          icon: Network,
          title: 'Live energy-flow map',
          description:
            'Grid, solar and battery feeding critical load, flexible load and the EV fleet. Line width and flow speed follow the power in each hour.',
          source: 'POST /api/optimization/run',
        },
        {
          icon: Zap,
          title: 'Hour-by-hour playback',
          description: 'Scrub or play through the day and compare the baseline with the optimized schedule.',
          source: 'baseline_schedule, optimized_schedule',
        },
        {
          icon: BatteryCharging,
          title: 'Battery state of charge',
          description: 'Charge level, charge and discharge power, and the end-of-day requirement.',
          source: 'battery_soc_kwh, battery_charge_kw',
        },
        {
          icon: PlugZap,
          title: 'Outages and unserved load',
          description: 'A cut grid link during outages and the share of each load that goes unserved.',
          source: 'grid.availability, critical_unserved_kw',
        },
      ]}
    >
      <Panel title="Layout preview" description="The structure of the map, without values.">
        <FlowSchematic />
      </Panel>
    </PlannedWorkspace>
  )
}
