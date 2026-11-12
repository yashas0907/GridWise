import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { presetRunRequest, usePresets, useRun } from '../../api/queries'
import type { PresetId } from '../../api/types'
import { NAV_ITEMS } from '../../app/navigation'
import { PageHeader } from '../../app/PageHeader'
import { EmptyState, ErrorPanel, HourScrubber, Panel, SegmentedControl, Skeleton, StatusPill } from '../../design'
import { PresetSelect } from '../shared/PresetSelect'
import { readHour, SCHEDULE_VIEWS, useScenarioParams } from '../shared/useScenarioParams'
import { defaultHour } from '../studio/studioModel'
import { EvidenceList, Segments } from './AnswerCard'
import { ContextCard } from './ContextCard'
import { Conversation, QuestionButtons } from './Conversation'
import { useCopilot, type CopilotTarget } from './copilotStore'
import { ENGINE_LABEL } from './engine/engine'
import { topicGroups } from './suggestions'

const COPILOT_DEFAULT_PRESET: PresetId = 'normal_day'

const SOURCES = [
  { value: 'preset', label: 'Preset scenarios' },
  { value: 'studio', label: 'Last Studio run' },
] as const

function Intro({ target, onAsk }: { target: CopilotTarget | null; onAsk: (q: string) => void }) {
  return (
    <Panel title="Ask about the selected results" description="Each answer is assembled by fixed rules from the backend's results. Every number in it is listed with the field it came from.">
      <ul className="space-y-1.5 text-sm text-fg-muted">
        <li>Answers separate simulation facts, how values are calculated, simulated operator considerations, and what the data cannot tell.</li>
        <li>The solver reports no reasons for its decisions, so answers describe conditions such as tariffs, limits and outages, never motives.</li>
        <li>Questions outside the simulation (live data, buildings, devices, forecasts) are declined, not guessed.</li>
      </ul>
      {target && (
        <div className="mt-4">
          <p className="mb-2 text-xs text-fg-subtle">Start with one of these:</p>
          <QuestionButtons
            questions={['Summarize the current scenario in simple language.', topicGroups(target)[0].questions[0], 'Why did the bill change?']}
            onAsk={onAsk}
          />
        </div>
      )}
    </Panel>
  )
}

export function CopilotPage() {
  const presets = usePresets()
  const [params, setParams] = useSearchParams()
  const scenario = useScenarioParams(presets.data, COPILOT_DEFAULT_PRESET)
  const { studioRun, answers, ask } = useCopilot()
  const [inspectedId, setInspectedId] = useState<string | null>(null)
  const nav = NAV_ITEMS.find((item) => item.path === '/copilot')

  const wantsStudio = params.get('source') === 'studio'
  const fromStudio = wantsStudio && studioRun !== null
  const run = useRun(!fromStudio && scenario.presetId ? presetRunRequest(scenario.presetId) : null)
  const view = scenario.view
  const hour = fromStudio ? readHour(params, defaultHour(studioRun.run.scenario)) : scenario.hour

  const target: CopilotTarget | null = fromStudio
    ? { run: studioRun.run, context: { ...studioRun.context, workspace: 'copilot', view, hour } }
    : run.data && scenario.presetId
      ? {
          run: run.data,
          context: {
            workspace: 'copilot',
            source: { kind: 'preset', presetId: scenario.presetId, name: run.data.scenario_name },
            view,
            hour,
          },
        }
      : null

  const inspected = answers.find((answer) => answer.id === inspectedId) ?? answers[answers.length - 1] ?? null
  const askNow = (question: string) => {
    if (!target) return
    setInspectedId(ask(question, target).id)
  }
  const setSource = (value: 'preset' | 'studio') =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value === 'studio') next.set('source', 'studio')
        else next.delete('source')
        next.delete('hour')
        return next
      },
      { replace: true },
    )
  const marked = target ? target.run.scenario.grid.availability.flatMap((up, h) => (up ? [] : [h])) : []

  return (
    <>
      <PageHeader
        title="Copilot"
        description={nav?.summary ?? ''}
        context={<StatusPill tone="info">{ENGINE_LABEL}</StatusPill>}
      />

      <div className="space-y-5">
        <Panel title="What is being explained" description="New answers use this selection. Earlier answers keep the selection they were asked about.">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="min-w-0 space-y-4">
              {studioRun ? (
                <SegmentedControl label="Results to explain" options={SOURCES} value={fromStudio ? 'studio' : 'preset'} onChange={setSource} />
              ) : (
                <p className="text-xs text-fg-subtle">
                  To explain a custom scenario, submit it with Run optimization in the{' '}
                  <Link to="/studio" className="text-cyan underline-offset-2 hover:underline">
                    Optimization Studio
                  </Link>
                  . Drafts that have not been run are never explained.
                </p>
              )}
              {wantsStudio && !studioRun && (
                <p role="note" className="text-xs text-warning">
                  No Studio run in this session yet, so a preset is shown instead.
                </p>
              )}
              {!fromStudio &&
                (presets.isPending ? (
                  <Skeleton className="h-16 w-full max-w-md" />
                ) : presets.isError ? (
                  <ErrorPanel error={presets.error} onRetry={() => void presets.refetch()} />
                ) : scenario.presetId ? (
                  <PresetSelect presets={presets.data} value={scenario.presetId} onChange={scenario.selectPreset} />
                ) : (
                  <EmptyState title="No scenarios available" description="The backend returned no presets." />
                ))}
              <div className="flex flex-wrap items-center gap-3">
                <SegmentedControl label="Schedule explained" options={SCHEDULE_VIEWS} value={view} onChange={scenario.setView} />
              </div>
              <HourScrubber hour={hour} onChange={scenario.setHour} markedHours={marked} markedLabel="Grid outage" label="Hour explained" />
            </div>
            <div className="min-w-0 rounded-panel border border-line bg-ink-950/40 p-4">
              {target ? (
                <ContextCard target={target} />
              ) : run.isError ? (
                <ErrorPanel error={run.error} onRetry={() => void run.refetch()} />
              ) : (
                <div aria-busy aria-label="Loading results" className="space-y-2">
                  <Skeleton className="h-5 w-2/3" />
                  <Skeleton className="h-5 w-1/2" />
                  <Skeleton className="h-5 w-3/5" />
                </div>
              )}
            </div>
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
          <section aria-label="Conversation" className="min-w-0">
            <Conversation
              target={target}
              intro={<Intro target={target} onAsk={askNow} />}
              inspectedId={inspected?.id ?? null}
              onInspect={setInspectedId}
            />
          </section>

          <aside className="min-w-0 space-y-5" aria-label="Suggested questions and evidence">
            <Panel title="Suggested questions" description="Grouped by topic, for the selection above.">
              {target ? (
                <div className="space-y-4">
                  {topicGroups(target).map((group) => (
                    <div key={group.id}>
                      <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">{group.label}</h3>
                      <QuestionButtons questions={group.questions} onAsk={askNow} />
                    </div>
                  ))}
                </div>
              ) : (
                <Skeleton className="h-40 w-full" />
              )}
            </Panel>

            <Panel
              className="hidden xl:block"
              title="Evidence"
              description={
                inspected ? (
                  <>
                    For: <Segments segments={inspected.title} />
                  </>
                ) : (
                  'The values behind an answer, with the backend field each one comes from.'
                )
              }
            >
              {inspected ? (
                <EvidenceList evidence={inspected.evidence} />
              ) : (
                <p className="text-xs text-fg-subtle">Ask a question to see its evidence here.</p>
              )}
            </Panel>
          </aside>
        </div>
      </div>
    </>
  )
}
