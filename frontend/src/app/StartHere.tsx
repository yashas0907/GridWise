import { X } from 'lucide-react'
import { useState } from 'react'

const KEY = 'gridwise-start-here-dismissed'

function readDismissed(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

/**
 * A one-sentence "Start here" for a first visit to a workspace: what to do first. Dismissed
 * per workspace and remembered in this browser; nothing else depends on it.
 */
export function StartHere({ id, text }: { id: string; text: string }) {
  const [dismissed, setDismissed] = useState(() => readDismissed().includes(id))
  if (dismissed) return null

  function dismiss() {
    setDismissed(true)
    try {
      localStorage.setItem(KEY, JSON.stringify([...new Set([...readDismissed(), id])]))
    } catch {
      // Storage can be unavailable; the hint stays hidden for this visit.
    }
  }

  return (
    <aside aria-label="Start here" className="mt-4 flex max-w-2xl items-start gap-3 rounded-panel border border-line-strong bg-surface-900 py-2.5 pl-4 pr-2 text-sm text-fg">
      <p className="min-w-0 flex-1 leading-relaxed">
        <span className="font-semibold">Start here: </span>
        {text}
      </p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss the start-here hint"
        className="touch-square -my-1 inline-grid size-8 shrink-0 place-items-center rounded-control text-fg-muted hover:bg-surface-700 hover:text-fg"
      >
        <X aria-hidden size={16} />
      </button>
    </aside>
  )
}
