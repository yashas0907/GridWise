import { ArrowUpRight, Ban, Calculator, CornerDownRight, Database, History, Lightbulb, type LucideIcon } from 'lucide-react'
import { Fragment, useId } from 'react'
import { Link } from 'react-router'
import { cn, StatusPill } from '../../design'
import { CONSIDERATION_NOTE, type Answer } from './engine/answer'
import { contextLabel, sameContext, type ContextSnapshot } from './engine/context'
import { EvidenceVisual } from './EvidenceVisual'
import { formatEvidence, isEvidence, plainLabel, type Evidence, type EvidenceCategory, type Segment } from './engine/evidence'

const CATEGORY_LABEL: Record<EvidenceCategory, string> = {
  simulation: 'Backend result',
  input: 'Scenario input',
  assumption: 'Backend assumption',
  derived: 'Calculated here',
  context: 'Your selection',
}

/** A sentence with its evidence values marked; hovering a value names its source. */
export function Segments({ segments }: { segments: Segment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        isEvidence(segment) ? (
          <EvidenceValue key={index} evidence={segment} />
        ) : (
          <Fragment key={index}>{segment}</Fragment>
        ),
      )}
    </>
  )
}

function EvidenceValue({ evidence }: { evidence: Evidence }) {
  const text = formatEvidence(evidence)
  const long = evidence.unit === 'text' && text.length > 40
  return (
    <span
      data-evidence={evidence.id}
      title={`${plainLabel(evidence.label)}: ${evidence.path === 'derived' ? evidence.formula : evidence.path}`}
      className={cn(
        'font-medium text-fg',
        !long && 'tabular underline decoration-fg-subtle decoration-dotted underline-offset-[3px]',
      )}
    >
      {text}
    </span>
  )
}

function evidenceSource(e: Evidence, byId: Map<string, Evidence>): string {
  if (e.path === 'derived') {
    const inputs = (e.inputs ?? []).map((id) => byId.get(id)?.label).filter(Boolean).map((label) => plainLabel(label!))
    return inputs.length > 0 ? `${e.formula}; from ${inputs.join(', ')}` : (e.formula ?? '')
  }
  if (e.path === 'context.hour') return 'The hour selected in the workspace'
  return e.source ? `${e.source}: ${e.path}` : e.path
}

/** Every value in an answer: label, exact value, where it comes from. */
export function EvidenceList({ evidence, className }: { evidence: Evidence[]; className?: string }) {
  const byId = new Map(evidence.map((e) => [e.id, e]))
  if (evidence.length === 0) {
    return <p className={cn('text-xs text-fg-subtle', className)}>This answer uses no values from the results.</p>
  }
  return (
    <ol className={cn('divide-y divide-line', className)}>
      {evidence.map((e) => (
        <li key={e.id} className="py-2 first:pt-0 last:pb-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="min-w-0 text-xs text-fg-muted">{plainLabel(e.label)}</span>
            <span className={cn('text-xs font-medium text-fg', e.unit !== 'text' && 'tabular')}>{formatEvidence(e)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-start gap-x-2 gap-y-1 text-[11px] leading-relaxed text-fg-subtle">
            <span className="shrink-0 rounded-control border border-line px-1.5">{CATEGORY_LABEL[e.category]}</span>
            <code className="min-w-0 break-all font-mono">{evidenceSource(e, byId)}</code>
          </div>
        </li>
      ))}
    </ol>
  )
}

const SECTIONS: Array<{ key: 'facts' | 'math' | 'considerations' | 'unavailable'; title: string; icon: LucideIcon }> = [
  { key: 'facts', title: 'Simulation facts', icon: Database },
  { key: 'math', title: 'How it is calculated', icon: Calculator },
  { key: 'considerations', title: 'Suggested operator considerations', icon: Lightbulb },
  { key: 'unavailable', title: 'Not available from this data', icon: Ban },
]

const STATUS: Record<Answer['status'], { tone: 'info' | 'caution' | 'neutral'; label: string } | null> = {
  answered: null,
  unsupported: { tone: 'caution', label: 'Not in the simulation' },
  clarify: { tone: 'neutral', label: 'Question not matched' },
  'needs-data': { tone: 'caution', label: 'Results not loaded' },
}

interface AnswerCardProps {
  answer: Answer
  /** The context on screen now; an answer about another context says so. */
  current: ContextSnapshot | null
  onAsk: (question: string) => void
  onNavigate?: () => void
  /** Wide layouts show evidence in a side pane; this selects the answer for it. */
  onInspect?: () => void
  inspected?: boolean
  headingLevel?: 2 | 3
}

export function AnswerCard({ answer, current, onAsk, onNavigate, onInspect, inspected, headingLevel = 3 }: AnswerCardProps) {
  const id = useId()
  const Heading = headingLevel === 2 ? 'h2' : 'h3'
  const earlier = current !== null && !sameContext(answer.context, current)
  const status = STATUS[answer.status]
  // Facts, suggestions and limitations stay visible; only the working folds away.
  const sections = SECTIONS.filter((section) => section.key !== 'math' && answer[section.key].length > 0)
  const math = answer.math

  return (
    <article aria-labelledby={`${id}-title`} className="space-y-3">
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-panel rounded-br-sm border border-line bg-surface-700/60 px-3 py-2 text-sm text-fg">
          <span className="sr-only">You asked: </span>
          {answer.question}
        </p>
      </div>

      <div
        className={cn(
          'rounded-panel border bg-surface-900 p-4',
          answer.status === 'answered' ? 'border-line' : 'border-warning/30',
          inspected && 'border-accent/50',
        )}
      >
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-fg-subtle">
          <span className="rounded-control border border-line px-2 py-0.5">{contextLabel(answer.context)}</span>
          {earlier && (
            <span className="inline-flex items-center gap-1 text-warning">
              <History aria-hidden size={12} />
              Earlier context: asked about a different selection than the one on screen now
            </span>
          )}
          {status && <StatusPill tone={status.tone}>{status.label}</StatusPill>}
        </div>

        <Heading id={`${id}-title`} className="mt-3 text-[15px] font-semibold text-fg">
          <Segments segments={answer.title} />
        </Heading>
        <p className="mt-1.5 text-sm leading-relaxed text-fg-muted">
          <Segments segments={answer.summary} />
        </p>

        {answer.status === 'answered' && <EvidenceVisual evidence={answer.evidence} contextHour={answer.context.hour} />}

        {sections.map(({ key, title, icon: Icon }) => (
          <section
            key={key}
            aria-label={title}
            className={cn(
              'mt-4',
              // Facts and suggestions look different: a solid rule for results, a dashed amber frame for advice.
              key === 'facts' && 'border-l-2 border-accent/50 pl-3',
              key === 'considerations' && 'rounded-control border border-dashed border-warning/40 bg-warning/[0.03] p-3',
            )}
          >
            <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
              <Icon aria-hidden size={13} className={key === 'unavailable' || key === 'considerations' ? 'text-warning' : 'text-accent'} />
              {title}
              {key === 'considerations' && <span className="ml-auto rounded-control border border-warning/40 px-1.5 py-px text-[10px] font-medium normal-case tracking-normal text-warning">Suggestion, not a result</span>}
            </h4>
            {key === 'considerations' && plainNote(answer) && (
              <p className="mt-1 text-xs text-fg-subtle">{CONSIDERATION_NOTE}</p>
            )}
            <ul className="mt-1.5 space-y-1.5 text-sm leading-relaxed text-fg-muted">
              {answer[key].map((segments, index) => (
                <li key={index} className="flex gap-2">
                  <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" />
                  <span className="min-w-0">
                    <Segments segments={segments} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <details className="group mt-4 rounded-control border border-line-strong bg-ink-950/40">
          <summary className="flex min-h-10 cursor-pointer select-none list-none items-center gap-2 px-3 text-xs font-medium text-fg hover:text-fg [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="text-fg-subtle transition-transform group-open:rotate-90">›</span>
            Show working: {math.length > 0 ? 'how it is calculated and ' : ''}
            {answer.evidence.length} evidence {answer.evidence.length === 1 ? 'value' : 'values'} with their source fields
          </summary>
          {math.length > 0 && (
            <section aria-label="How it is calculated" className="px-3 pt-1">
              <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-fg-muted">
                <Calculator aria-hidden size={13} className="text-accent" />
                How it is calculated
              </h4>
              <ul className="mt-1.5 space-y-1.5 text-sm leading-relaxed text-fg-muted">
                {math.map((segments, index) => (
                  <li key={index} className="flex gap-2">
                    <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-fg-subtle" />
                    <span className="min-w-0">
                      <Segments segments={segments} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <EvidenceList evidence={answer.evidence} className="px-3 pb-3 pt-2" />
        </details>

        {(answer.links.length > 0 || onInspect) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {answer.links.map((link) => (
              <Link
                key={link.to + link.label}
                to={link.to}
                onClick={onNavigate}
                className="inline-flex items-center gap-1 rounded-control border border-line-strong px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg"
              >
                {link.label}
                <ArrowUpRight aria-hidden size={13} />
              </Link>
            ))}
            {onInspect && (
              <button
                type="button"
                onClick={onInspect}
                aria-pressed={inspected}
                className="hidden items-center gap-1 rounded-control border border-line-strong px-2.5 py-1 text-xs font-medium text-fg-muted transition-colors hover:text-fg xl:inline-flex"
              >
                Show evidence beside the answer
              </button>
            )}
          </div>
        )}

        {answer.followUps.length > 0 && (
          <div className="mt-3 border-t border-line pt-3">
            <p className="text-[11px] text-fg-subtle">Follow-up questions</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {answer.followUps.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => onAsk(question)}
                  className="inline-flex items-center gap-1 rounded-control border border-line-strong bg-surface-800 px-2.5 py-1 text-left text-xs text-fg-muted transition-colors hover:border-accent/40 hover:text-fg"
                >
                  <CornerDownRight aria-hidden size={12} className="shrink-0" />
                  {question}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </article>
  )
}

/** The actions answer already leads with the note; other answers show it above their list. */
function plainNote(answer: Answer): boolean {
  return answer.intent !== 'actions'
}
