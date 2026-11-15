import type { ReactNode } from 'react'
import type { ResilienceStatus, SolverStatus } from '../api/types'
import { cn } from './cn'
import { RESILIENCE_STATUS, solverStatusMeta, type Tone } from './status'

const TONE_CLASS: Record<Tone, string> = {
  positive: 'text-emerald border-emerald/30 bg-emerald/10',
  caution: 'text-warning border-warning/30 bg-warning/10',
  critical: 'text-danger border-danger/30 bg-danger/10',
  neutral: 'text-fg-muted border-line-strong bg-surface-700/60',
  info: 'text-accent border-accent/30 bg-accent/10',
}

const DOT_CLASS: Record<Tone, string> = {
  positive: 'bg-emerald',
  caution: 'bg-warning',
  critical: 'bg-danger',
  neutral: 'bg-fg-subtle',
  info: 'bg-accent',
}

interface StatusPillProps {
  tone: Tone
  children: ReactNode
  className?: string
  title?: string
}

export function StatusPill({ tone, children, className, title }: StatusPillProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 text-[12.5px] font-medium',
        TONE_CLASS[tone],
        className,
      )}
    >
      <span aria-hidden className={cn('size-1.5 rounded-full', DOT_CLASS[tone])} />
      {children}
    </span>
  )
}

export function ResilienceStatusPill({ status }: { status: ResilienceStatus }) {
  const meta = RESILIENCE_STATUS[status]
  return (
    <StatusPill tone={meta.tone} title={meta.title}>
      {meta.label}
    </StatusPill>
  )
}

export function SolverStatusPill({ status }: { status: SolverStatus }) {
  const meta = solverStatusMeta(status)
  return <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
}
