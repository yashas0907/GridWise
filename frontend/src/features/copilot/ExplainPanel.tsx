import { ArrowUpRight, X } from 'lucide-react'
import { useEffect, useId, useRef, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { StatusPill } from '../../design'
import { ContextCard } from './ContextCard'
import { Conversation, QuestionButtons } from './Conversation'
import { useCopilot, type CopilotTarget } from './copilotStore'
import { WORKSPACE_LABEL } from './engine/context'
import { ENGINE_LABEL } from './engine/engine'
import { quickQuestions } from './suggestions'

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/** The Copilot workspace address for the same results, schedule and hour. */
function workspaceHref(target: CopilotTarget): string {
  const { context } = target
  const params = new URLSearchParams()
  if (context.source.kind === 'preset') params.set('preset', context.source.presetId)
  else params.set('source', 'studio')
  params.set('view', context.view)
  params.set('hour', String(context.hour))
  return `/copilot?${params.toString()}`
}

/**
 * The Explain slide-over: a modal dialog over the current workspace that explains exactly what
 * that workspace shows. Focus moves into it, stays inside while it is open, and returns to the
 * Explain button when it closes (Escape, the close button or the backdrop).
 */
export function ExplainPanel() {
  const { panelOpen, closePanel, current, ask } = useCopilot()
  if (!panelOpen) return null
  return <Dialog target={current} onClose={closePanel} onAsk={(q) => current && ask(q, current)} />
}

function Dialog({ target, onClose, onAsk }: { target: CopilotTarget | null; onClose: () => void; onAsk: (q: string) => void }) {
  const id = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    ;(inputRef.current && !inputRef.current.disabled ? inputRef.current : closeRef.current)?.focus()
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = overflow
      opener?.focus()
    }
  }, [])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
      return
    }
    if (event.key !== 'Tab' || !panelRef.current) return
    const all = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
    // Skip elements hidden by CSS; without layout information (tests) keep them all.
    const shown = all.filter((el) => el.offsetParent !== null)
    const items = shown.length > 0 ? shown : all
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="fixed inset-0 z-50 print:hidden">
      <div aria-hidden className="absolute inset-0 bg-ink-950/70 backdrop-blur-[2px]" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        onKeyDown={onKeyDown}
        className="absolute inset-y-0 right-0 flex w-full flex-col border-l border-line bg-surface-900 shadow-2xl sm:w-[460px] lg:w-[520px]"
      >
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-[15px] font-semibold text-fg">
              Explain {target ? WORKSPACE_LABEL[target.context.workspace] : 'this workspace'}
            </h2>
            <p id={`${id}-description`} className="mt-1">
              <StatusPill tone="info">{ENGINE_LABEL}</StatusPill>
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close the explanation panel"
            className="rounded-control border border-line p-1.5 text-fg-muted hover:text-fg"
          >
            <X aria-hidden size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {target ? (
            <>
              <section aria-label="What is being explained" className="rounded-panel border border-line bg-ink-950/40 p-3">
                <ContextCard target={target} />
              </section>
              <section aria-label="Suggested questions">
                <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-fg-subtle">Suggested questions</h3>
                <QuestionButtons questions={quickQuestions(target)} onAsk={onAsk} />
              </section>
            </>
          ) : (
            <p className="rounded-panel border border-line p-3 text-sm text-fg-muted">
              This workspace has no results to explain yet. Once its results have loaded (or, in the Studio, once a run has been submitted), the Copilot explains exactly what it shows.
            </p>
          )}
          <Conversation
            target={target}
            inputRef={inputRef}
            onNavigate={onClose}
            intro={<p className="text-xs text-fg-subtle">Earlier answers from this session appear here, each marked with what it was about.</p>}
          />
        </div>

        {target && (
          <footer className="border-t border-line px-4 py-3 sm:px-5">
            <Link
              to={workspaceHref(target)}
              onClick={onClose}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan hover:underline"
            >
              Open the Copilot workspace for these results
              <ArrowUpRight aria-hidden size={13} />
            </Link>
          </footer>
        )}
      </div>
    </div>
  )
}
