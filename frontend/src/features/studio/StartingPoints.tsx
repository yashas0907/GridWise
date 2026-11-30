import { Sparkles } from 'lucide-react'
import { cn } from '../../design'
import type { Overrides, StudioControls } from './studioModel'

/**
 * One-click experiments for a first visit. Each one only fills in existing controls (it never
 * runs anything), so every change stays visible, editable and resettable like a manual edit.
 */
interface StartingPoint {
  id: string
  title: string
  /** The question the experiment answers once it is run. */
  question: string
  make: (base: StudioControls) => Overrides
}

const STARTING_POINTS: StartingPoint[] = [
  {
    id: 'battery',
    title: 'Double the battery',
    question: 'Does a battery twice as big cut the peak and the bill?',
    make: (b) => ({
      batteryCapacity: Math.min(3200, b.batteryCapacity * 2),
      chargePower: Math.min(800, b.chargePower * 2),
      dischargePower: Math.min(800, b.dischargePower * 2),
    }),
  },
  {
    id: 'outage',
    title: 'Evening blackout',
    question: 'With no grid from 18:00 to 21:00, how much can solar and the battery keep running?',
    make: () => ({ outageHours: [18, 19, 20], loadShedding: true }),
  },
  {
    id: 'cloudy',
    title: 'Cloudy middle of the day',
    question: 'What happens when clouds cut the sun to 40% from 11:00 to 15:00?',
    make: () => ({ solarReductionHours: [11, 12, 13, 14], solarReductionFactor: 0.4 }),
  },
  {
    id: 'carbon',
    title: 'Price carbon higher',
    question: 'If GridWise cares more about carbon, does it charge the battery at different times? (Never billed.)',
    make: (b) => ({ carbonPrice: Math.min(100, Math.max(10, Math.round(b.carbonPrice * 3))) }),
  },
]

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function StartingPoints({ base, draft, onApply }: { base: StudioControls; draft: StudioControls; onApply: (changes: Overrides) => void }) {
  return (
    <section aria-labelledby="studio-starting-points" className="rounded-panel border border-line bg-surface-900 p-4">
      <h3 id="studio-starting-points" className="flex items-center gap-2 text-[15px] font-semibold text-fg">
        <Sparkles aria-hidden size={15} className="text-accent" />
        Starting points
      </h3>
      <p className="mt-0.5 text-xs text-fg-subtle">
        Each one sets a few sliders for you. Nothing runs until you press Run optimization.
      </p>
      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        {STARTING_POINTS.map((point) => {
          const changes = point.make(base)
          const applied = Object.entries(changes).every(([key, value]) => same(draft[key as keyof StudioControls], value))
          return (
            <li key={point.id}>
              <button
                type="button"
                onClick={() => onApply(changes)}
                aria-pressed={applied}
                className={cn(
                  'flex h-full min-h-11 w-full flex-col gap-0.5 rounded-control border px-3 py-2 text-left transition-colors',
                  applied ? 'border-accent/60 bg-accent/10' : 'border-line hover:border-line-strong hover:bg-surface-800',
                )}
              >
                <span className="text-sm font-medium text-fg">
                  {point.title}
                  {applied && <span className="ml-1.5 text-xs font-normal text-accent">In your draft</span>}
                </span>
                <span className="text-xs leading-snug text-fg-muted">{point.question}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
