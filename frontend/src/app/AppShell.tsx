import { MessagesSquare } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { usePresets } from '../api/queries'
import { splitPresetName } from '../domain/resilience'
import { useCopilot } from '../features/copilot/copilotStore'
import { CopilotProvider } from '../features/copilot/CopilotProvider'
import { ExplainPanel } from '../features/copilot/ExplainPanel'
import { useStoredScenario } from '../features/shared/scenarioStore'
import { cn } from '../design'
import { ConnectionIndicator } from './ConnectionIndicator'
import { Wordmark } from './Logo'
import { NAV_ITEMS } from './navigation'
import { ThemeToggle } from './ThemeToggle'

/** Workspaces that read the shared ?preset&view&hour context: links keep the scenario on screen. */
const CONTEXT_PATHS = new Set(['/command', '/twin', '/resilience', '/analytics', '/copilot'])

/** Links into a workspace carry the scenario on screen, or else the one last chosen anywhere. */
function useContextHref() {
  const { search } = useLocation()
  const stored = useStoredScenario()
  const params = new URLSearchParams(search)
  const kept = new URLSearchParams()
  const preset = params.get('preset') ?? stored.preset
  if (preset) {
    kept.set('preset', preset)
    const view = params.get('view') ?? stored.view
    if (view) kept.set('view', view)
    const hour = params.get('hour') ?? (preset === stored.preset && stored.hour !== null ? String(stored.hour) : null)
    if (hour !== null) kept.set('hour', hour)
  }
  const query = kept.toString()
  return (path: string) => (CONTEXT_PATHS.has(path) && query ? `${path}?${query}` : path)
}

/** The scenario every workspace is showing, named once in the top bar. */
function ActiveScenario() {
  const { pathname } = useLocation()
  const stored = useStoredScenario()
  const presets = usePresets()
  const preset = presets.data?.find((item) => item.id === stored.preset)
  if (!preset || !CONTEXT_PATHS.has(`/${pathname.split('/')[1]}`)) return null
  const { letter, title } = splitPresetName(preset.name)
  return (
    <p
      className="flex min-w-0 items-center gap-2 rounded-control border border-line bg-surface-900 px-2 py-1 text-[13px] text-fg"
      title="Every workspace shows this scenario. Change it from any scenario picker."
    >
      <span className="sr-only">Active scenario: </span>
      {letter && (
        <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-[5px] bg-accent/15 font-display text-[13px] font-bold text-accent">
          {letter}
        </span>
      )}
      <span className={cn('truncate', letter && 'max-sm:sr-only')}>{title}</span>
      <span className="hidden shrink-0 text-fg-subtle xl:inline">· {stored.view === 'baseline' ? 'Without GridWise' : 'With GridWise'}</span>
    </p>
  )
}

function SidebarNav() {
  const href = useContextHref()
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-1">
      {NAV_ITEMS.map(({ label, purpose, path, icon: Icon }) => (
        <NavLink
          key={path}
          to={href(path)}
          end={path === '/command'}
          className={({ isActive }) =>
            cn(
              'group relative flex items-start gap-3 rounded-control px-3 py-2 transition-colors duration-150',
              isActive ? 'bg-accent/12 text-fg' : 'text-fg hover:bg-surface-700',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span aria-hidden className={cn('absolute inset-y-2 left-0 w-[3px] rounded-full transition-colors', isActive ? 'bg-brand' : 'bg-transparent')} />
              <Icon aria-hidden size={18} strokeWidth={1.75} className={cn('mt-0.5 shrink-0', isActive ? 'text-accent' : 'text-fg-muted group-hover:text-fg')} />
              <span className="min-w-0">
                <span className="block font-display text-[15.5px] font-semibold leading-tight tracking-[-0.01em]">{label}</span>
                <span aria-hidden className="block text-[12.5px] leading-snug text-fg-subtle">
                  {purpose}
                </span>
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

function MobileNav() {
  const href = useContextHref()
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface-900 pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden"
    >
      <ul className="grid grid-cols-6">
        {NAV_ITEMS.map(({ label, shortLabel, path, icon: Icon }) => (
          <li key={path}>
            <NavLink
              to={href(path)}
              end={path === '/command'}
              className={({ isActive }) =>
                cn(
                  'flex min-h-12 flex-col items-center justify-center gap-1 px-1 py-2 text-[10.5px] leading-tight',
                  isActive ? 'font-semibold text-fg' : 'text-fg-subtle',
                )
              }
            >
              <Icon aria-hidden size={19} />
              <span className="text-center" aria-hidden>{shortLabel}</span>
              <span className="sr-only">{label}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/** Opens the Copilot's Explain panel for exactly what the current workspace shows. */
function ExplainButton() {
  const { current, panelOpen, openPanel } = useCopilot()
  return (
    <button
      type="button"
      onClick={openPanel}
      disabled={!current}
      aria-haspopup="dialog"
      aria-expanded={panelOpen}
      aria-label="Explain this view"
      title={current ? 'Explain what this workspace shows' : 'Available once this workspace has results'}
      className="touch-target inline-flex shrink-0 items-center gap-1.5 rounded-control border border-fg px-3 py-1.5 text-sm font-medium text-fg transition-colors hover:bg-fg hover:text-surface-900 disabled:cursor-not-allowed disabled:border-line disabled:text-fg-subtle disabled:hover:bg-transparent"
    >
      <MessagesSquare aria-hidden size={14} />
      Explain<span className="max-sm:sr-only"> this view</span>
    </button>
  )
}

/** Sidebar on desktop, top bar plus bottom tab bar on small screens; pages render in <Outlet />. */
export function AppShell() {
  return (
    <CopilotProvider>
      <Shell />
      <ExplainPanel />
    </CopilotProvider>
  )
}

function Shell() {
  const { pathname } = useLocation()
  const onCopilot = pathname.startsWith('/copilot')
  const current = NAV_ITEMS.find((item) => pathname.startsWith(item.path))

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[256px_minmax(0,1fr)] print:block">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface-700 focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface-900 px-3 py-5 lg:flex print:hidden">
        <div className="px-3 pb-7">
          <Link to="/" aria-label="GridWise home" className="inline-block rounded-control">
            <Wordmark />
          </Link>
        </div>
        <SidebarNav />
        <div className="space-y-3 border-t border-line px-3 pt-4">
          <p className="text-[12.5px] leading-snug text-fg-subtle">
            A simulated example campus. GridWise doesn’t control any real equipment.
          </p>
          <ConnectionIndicator />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-line bg-ink-950/95 px-4 backdrop-blur-sm sm:px-6 lg:px-8 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <span className="lg:hidden">
              <Link to="/" aria-label="GridWise home" className="inline-block rounded-control">
                <Wordmark />
              </Link>
            </span>
            <span className="hidden shrink-0 text-sm text-fg-muted lg:inline">{current ? current.label : 'GridWise'}</span>
            <ActiveScenario />
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <span className="lg:hidden">
              <ConnectionIndicator compact />
            </span>
            <ThemeToggle />
            {!onCopilot && <ExplainButton />}
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>

      <MobileNav />
    </div>
  )
}
