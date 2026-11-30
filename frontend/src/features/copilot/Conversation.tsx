import { SendHorizontal, Trash2 } from 'lucide-react'
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { cn, PRIMARY_BUTTON, useReducedMotion } from '../../design'
import { AnswerCard } from './AnswerCard'
import { useCopilot, type CopilotTarget } from './copilotStore'
import { plainText } from './engine/evidence'

interface ConversationProps {
  /** What new questions are about; null while the results are loading. */
  target: CopilotTarget | null
  /** Shown while the conversation is empty. */
  intro: ReactNode
  onNavigate?: () => void
  inspectedId?: string | null
  onInspect?: (id: string) => void
  /** The answer card's "Show evidence" button; falls back to onInspect. */
  onShowEvidence?: (id: string) => void
  inputRef?: RefObject<HTMLInputElement | null>
  className?: string
}

/** The shared conversation: earlier answers keep their own context; new ones use `target`. */
export function Conversation({ target, intro, onNavigate, inspectedId, onInspect, onShowEvidence, inputRef, className }: ConversationProps) {
  const id = useId()
  const { answers, ask, clear } = useCopilot()
  const [draft, setDraft] = useState('')
  const reducedMotion = useReducedMotion()
  const lastRef = useRef<HTMLLIElement | null>(null)
  const seen = useRef(answers.length)
  const latest = answers[answers.length - 1]

  // Bring a new answer into view (not the existing ones when the conversation first shows).
  useEffect(() => {
    const added = answers.length > seen.current
    seen.current = answers.length
    if (added) lastRef.current?.scrollIntoView?.({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' })
  }, [answers.length, reducedMotion])

  function submit(question: string) {
    const text = question.trim()
    if (!text || !target) return
    const answer = ask(text, target)
    onInspect?.(answer.id)
    setDraft('')
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    submit(draft)
  }

  return (
    <div className={cn('flex min-w-0 flex-col', className)}>
      <p role="status" className="sr-only">
        {latest ? `Answer: ${plainText(latest.title)}. ${plainText(latest.summary)}` : ''}
      </p>

      {answers.length === 0 ? (
        intro
      ) : (
        <ol aria-label="Conversation" className="space-y-6">
          {answers.map((answer, index) => (
            <li key={answer.id} ref={index === answers.length - 1 ? lastRef : undefined} className="scroll-mt-20">
              <AnswerCard
                answer={answer}
                current={target?.context ?? null}
                onAsk={submit}
                onNavigate={onNavigate}
                onInspect={(onShowEvidence ?? onInspect) ? () => (onShowEvidence ?? onInspect)!(answer.id) : undefined}
                inspected={inspectedId === answer.id}
              />
            </li>
          ))}
        </ol>
      )}

      <form onSubmit={onSubmit} className="mt-5 rounded-panel border border-line bg-surface-900 p-3">
        <label htmlFor={`${id}-question`} className="block text-xs font-medium text-fg-muted">
          Ask about this simulated day
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            ref={inputRef}
            id={`${id}-question`}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={!target}
            maxLength={300}
            autoComplete="off"
            placeholder={target ? 'For example: why did the bill change?' : 'Waiting for results…'}
            aria-describedby={`${id}-hint`}
            className="min-w-0 flex-1 rounded-control border border-line-strong bg-ink-950 px-3 py-2 text-sm text-fg placeholder:text-fg-subtle disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={!target || draft.trim() === ''}
            className={cn(PRIMARY_BUTTON, 'shrink-0')}
          >
            <SendHorizontal aria-hidden size={15} />
            Ask
          </button>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p id={`${id}-hint`} className="text-[11px] leading-relaxed text-fg-subtle">
            Answered on this device from the scenario’s results, by fixed rules (not an AI chatbot). Nothing is sent anywhere.
          </p>
          {answers.length > 0 && (
            <button
              type="button"
              onClick={clear}
              className="inline-flex items-center gap-1 text-[11px] text-fg-subtle hover:text-fg"
            >
              <Trash2 aria-hidden size={12} />
              Clear conversation
            </button>
          )}
        </div>
      </form>
    </div>
  )
}

/** Suggested questions as buttons. */
export function QuestionButtons({ questions, onAsk, disabled }: { questions: string[]; onAsk: (q: string) => void; disabled?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {questions.map((question) => (
        <li key={question}>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAsk(question)}
            className="rounded-control border border-line-strong bg-surface-800 px-2.5 py-1 text-left text-xs text-fg-muted transition-colors hover:border-accent/40 hover:text-fg disabled:opacity-50"
          >
            {question}
          </button>
        </li>
      ))}
    </ul>
  )
}
