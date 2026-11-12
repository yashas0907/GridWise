import { NavLink, Outlet, useLocation } from 'react-router'
import { cn } from '../design'
import { ConnectionIndicator } from './ConnectionIndicator'
import { Wordmark } from './Logo'
import { COPILOT_ITEM, NAV_ITEMS } from './navigation'

function SidebarNav() {
  return (
    <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
      {NAV_ITEMS.map(({ label, path, icon: Icon }) => (
        <NavLink
          key={path}
          to={path}
          end={path === '/'}
          className={({ isActive }) =>
            cn(
              'group relative flex items-center gap-3 rounded-control px-3 py-2 text-sm transition-colors duration-150',
              isActive ? 'bg-surface-800 text-fg' : 'text-fg-muted hover:bg-surface-900 hover:text-fg',
            )
          }
        >
          {({ isActive }) => (
            <>
              <span
                aria-hidden
                className={cn(
                  'absolute inset-y-1.5 left-0 w-0.5 rounded-full transition-colors',
                  isActive ? 'bg-cyan' : 'bg-transparent',
                )}
              />
              <Icon aria-hidden size={17} className={isActive ? 'text-cyan' : 'text-fg-subtle group-hover:text-fg-muted'} />
              {label}
            </>
          )}
        </NavLink>
      ))}

      <div className="mt-6 border-t border-line pt-4">
        <span
          aria-disabled="true"
          title={COPILOT_ITEM.note}
          className="flex cursor-not-allowed items-center gap-3 rounded-control px-3 py-2 text-sm text-fg-subtle"
        >
          <COPILOT_ITEM.icon aria-hidden size={17} />
          {COPILOT_ITEM.label}
          <span className="ml-auto rounded-full border border-line px-1.5 text-[11px]">Planned</span>
        </span>
        <p className="px-3 text-xs leading-relaxed text-fg-subtle">Not connected yet.</p>
      </div>
    </nav>
  )
}

function MobileNav() {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-sm lg:hidden print:hidden"
    >
      <ul className="grid grid-cols-5">
        {NAV_ITEMS.map(({ label, shortLabel, path, icon: Icon }) => (
          <li key={path}>
            <NavLink
              to={path}
              end={path === '/'}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center gap-1 px-1 py-2 text-[10.5px] leading-tight',
                  isActive ? 'text-cyan' : 'text-fg-muted',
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

/** Sidebar on desktop, top bar plus bottom tab bar on small screens; pages render in <Outlet />. */
export function AppShell() {
  const { pathname } = useLocation()
  const current = NAV_ITEMS.find((item) => (item.path === '/' ? pathname === '/' : pathname.startsWith(item.path)))

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[248px_minmax(0,1fr)] print:block">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-surface-700 focus:px-3 focus:py-2 focus:text-sm"
      >
        Skip to content
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-ink-950 px-3 py-5 lg:flex print:hidden">
        <div className="px-3 pb-7">
          <Wordmark />
        </div>
        <SidebarNav />
        <div className="px-3 pt-4">
          <ConnectionIndicator />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-line bg-ink-950/90 px-4 backdrop-blur-sm sm:px-6 lg:px-8 print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <span className="lg:hidden">
              <Wordmark />
            </span>
            <span className="hidden truncate text-sm text-fg-muted lg:inline">
              {current ? current.label : 'GridWise'}
              <span className="text-fg-subtle"> / Campus energy, simulated</span>
            </span>
          </div>
          <span className="lg:hidden">
            <ConnectionIndicator compact />
          </span>
          <span className="hidden text-xs text-fg-subtle lg:inline">
            All data is simulated. GridWise controls no real equipment.
          </span>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1320px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8 print:max-w-none print:p-0">
          <Outlet />
        </main>
      </div>

      <MobileNav />
    </div>
  )
}
