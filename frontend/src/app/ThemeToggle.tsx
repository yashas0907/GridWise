import { Moon, Sun } from 'lucide-react'
import { cn } from '../design'
import { useTheme } from './theme'

/** Switches between the daylight and night control room; the choice is remembered. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme()
  const dark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label="Dark theme"
      title={dark ? 'Switch to the light theme' : 'Switch to the dark theme'}
      className={cn(
        'touch-target inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-line-strong text-fg transition-colors hover:bg-surface-700',
        className,
      )}
    >
      {dark ? <Sun aria-hidden size={17} /> : <Moon aria-hidden size={17} />}
    </button>
  )
}
