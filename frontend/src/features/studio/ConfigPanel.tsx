import { ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { CampusScenario } from '../../api/types'
import { cn, Panel } from '../../design'
import { ControlField } from './ControlField'
import { StartingPoints } from './StartingPoints'
import {
  CONTROL_SPECS,
  GROUPS,
  inputSummary,
  type ControlGroup,
  type ControlKey,
  type Overrides,
  type StudioControls,
  type ValidationErrors,
} from './studioModel'

interface ConfigPanelProps {
  draft: StudioControls
  base: StudioControls
  changes: ControlKey[]
  errors: ValidationErrors
  /** Field errors the backend returned for the last submission, by control. */
  serverErrors: ValidationErrors
  onChange: <K extends ControlKey>(key: K, value: StudioControls[K]) => void
  /** The scenario the draft would send, for the input summary. */
  draftScenario: CampusScenario | null
  /** Applies a starting point's controls to the draft. */
  onApply: (changes: Overrides) => void
}

/** Open on arrival: the inputs most experiments start with. The rest open on request. */
const OPEN_GROUPS = new Set<ControlGroup>(['solar', 'battery', 'grid'])

/** The real objective, as the backend computes it. No other objective controls exist. */
function ObjectiveExplainer({ loadShedding }: { loadShedding: boolean }) {
  return (
    <div className="rounded-control border border-line bg-ink-950/40 p-3 text-xs leading-relaxed text-fg-muted">
      <p className="font-medium text-fg">What the optimizer minimizes</p>
      <p className="mt-1.5 font-mono text-[11px] text-fg-muted">
        energy charge × energy weight
        <br />+ demand charge × demand weight
        <br />+ emissions (kg) × carbon price
        <br />+ battery wear cost
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-4">
        <li>Weights steer the optimizer. They never change the electricity bill, which always uses the real tariff and demand charge.</li>
        <li>The carbon price is not a tax: it is never added to the bill.</li>
        <li>
          {loadShedding
            ? 'With load shedding allowed, the solver works in priority order: first protect critical load, then flexible load and EV energy, then the end-of-day battery requirement, and only then cost.'
            : 'With load shedding not allowed, every kWh must be served, so only cost is optimized; a scenario that cannot serve everything is infeasible.'}
        </li>
      </ul>
    </div>
  )
}

function Group({
  title,
  summary,
  changed,
  children,
  collapsible = false,
}: {
  title: string
  summary: string
  changed: number
  children: ReactNode
  collapsible?: boolean
}) {
  // A collapsed group with changes (a shared link, a starting point) opens so they are visible.
  const [open, setOpen] = useState(!collapsible || changed > 0)
  const shown = open || changed > 0
  const id = useId()
  const heading = (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
      <span className="text-[15px] font-semibold text-fg">{title}</span>
      {changed > 0 && (
        <span className="rounded-full bg-accent/10 px-1.5 py-0.5 text-[11px] font-medium text-accent tabular">
          {changed} changed
        </span>
      )}
    </span>
  )
  return (
    <section aria-labelledby={`${id}-title`} className="min-w-0 rounded-panel border border-line bg-surface-900">
      <header className="px-4 pt-3.5">
        {collapsible ? (
          <h3 id={`${id}-title`}>
            <button
              type="button"
              aria-expanded={shown}
              aria-controls={`${id}-body`}
              onClick={() => setOpen(!open)}
              className="flex w-full items-center gap-2 text-left"
            >
              {heading}
              <ChevronDown aria-hidden size={16} className={cn('shrink-0 text-fg-subtle transition-transform', shown && 'rotate-180')} />
            </button>
          </h3>
        ) : (
          <h3 id={`${id}-title`}>{heading}</h3>
        )}
        <p className="mt-0.5 text-xs text-fg-subtle">{summary}</p>
      </header>
      <div id={`${id}-body`} hidden={!shown} className="space-y-5 px-4 pb-4 pt-4">
        {children}
      </div>
    </section>
  )
}

/** Starting points, then every Studio control, grouped; only the most used groups start open. */
export function ConfigPanel({ draft, base, changes, errors, serverErrors, onChange, draftScenario, onApply }: ConfigPanelProps) {
  const changedSet = new Set(changes)
  const facts = draftScenario ? inputSummary(draftScenario) : []

  return (
    <div className="space-y-4">
      <StartingPoints base={base} draft={draft} onApply={onApply} />
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
        {GROUPS.map((group) => {
          const specs = CONTROL_SPECS.filter((spec) => spec.group === group.id)
          return (
            <Group
              key={group.id}
              title={group.title}
              summary={group.summary}
              changed={specs.filter((spec) => changedSet.has(spec.key)).length}
              collapsible={!OPEN_GROUPS.has(group.id)}
            >
              {specs.map((spec) => (
                <ControlField
                  key={spec.key}
                  spec={spec}
                  value={draft[spec.key]}
                  baseValue={base[spec.key]}
                  error={errors[spec.key] ?? serverErrors[spec.key]}
                  onChange={(value) => onChange(spec.key, value as never)}
                />
              ))}
              {group.id === 'objectives' && <ObjectiveExplainer loadShedding={draft.loadShedding} />}
            </Group>
          )
        })}
      </div>

      <Panel title="Your inputs at a glance" description="Sums of the scenario you are about to send. Inputs, not results: only a run shows what the optimizer does.">
        <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
          {facts.map((fact) => (
            <div key={fact.label} className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <dt className="text-xs text-fg-subtle">{fact.label}</dt>
              <dd className="text-right text-sm text-fg tabular">{fact.value}</dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  )
}
