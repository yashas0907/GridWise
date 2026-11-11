import { BackendStatus } from './components/BackendStatus'

export default function App() {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4">
          <span
            aria-hidden
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-lg font-bold text-white"
          >
            G
          </span>
          <div>
            <h1 className="text-xl font-bold leading-tight">GridWise</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI-powered energy optimization
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <section>
          <h2 className="text-2xl font-semibold">Foundation setup</h2>
          <p className="mt-2 max-w-2xl text-slate-600 dark:text-slate-300">
            The development environment is running. The energy digital twin, optimizer
            and analytics will be added in later phases. No energy data is shown yet.
          </p>
        </section>

        <BackendStatus />
      </main>
    </div>
  )
}
