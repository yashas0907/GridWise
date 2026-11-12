import {
  ChartColumn,
  LayoutDashboard,
  MessagesSquare,
  Network,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  /** Used in the mobile tab bar. */
  shortLabel: string
  path: string
  icon: LucideIcon
  /** One line shown in the page header and the mobile menu. */
  summary: string
  /** The workspace exists only as a placeholder describing what is planned. */
  planned?: boolean
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Command Center',
    shortLabel: 'Overview',
    path: '/',
    icon: LayoutDashboard,
    summary: 'The campus at a glance: the optimized day against the baseline, its trade-offs, and what needs attention.',
  },
  {
    label: 'Digital Twin',
    shortLabel: 'Twin',
    path: '/twin',
    icon: Network,
    summary: 'How energy moves between the grid, solar, the battery and the campus, hour by hour.',
  },
  {
    label: 'Optimization Studio',
    shortLabel: 'Studio',
    path: '/studio',
    icon: SlidersHorizontal,
    summary: 'Build a scenario, run the optimizer on it, and compare the result with the baseline and its base scenario.',
  },
  {
    label: 'Resilience Center',
    shortLabel: 'Resilience',
    path: '/resilience',
    icon: ShieldCheck,
    summary: 'What keeps running when the grid fails or solar drops, and what has to be shed.',
  },
  {
    label: 'Analytics',
    shortLabel: 'Analytics',
    path: '/analytics',
    icon: ChartColumn,
    summary: 'The five simulated presets in depth: energy, cost, carbon and resilience, side by side, with exports.',
  },
]

/** Reserved, not implemented: GridWise has no AI assistant yet. */
export const COPILOT_ITEM = {
  label: 'Copilot',
  icon: MessagesSquare,
  note: 'Planned. Explanations of optimization results will appear here; no assistant is connected yet.',
} as const
