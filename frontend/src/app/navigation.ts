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
  /** A few words under the label in the sidebar: what you go there to do. */
  purpose: string
  /** The first thing to do on a first visit (the dismissible "Start here" hint). */
  startHere: string
  /** The workspace exists only as a placeholder describing what is planned. */
  planned?: boolean
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    label: 'Command Center',
    shortLabel: 'Command',
    path: '/command',
    icon: LayoutDashboard,
    purpose: 'Today, at a glance',
    startHere: 'pick a scenario at the top. This page, and every other workspace, then shows that same scenario.',
    summary: 'The campus at a glance: the optimized day against the baseline, its trade-offs, and what needs attention.',
  },
  {
    label: 'Digital Twin',
    shortLabel: 'Twin',
    path: '/twin',
    icon: Network,
    purpose: 'Watch energy move',
    startHere: 'press Play under the campus to watch the day, or select any equipment to inspect it.',
    summary: 'How energy moves between the grid, solar, the battery and the campus, hour by hour.',
  },
  {
    label: 'Optimization Studio',
    shortLabel: 'Studio',
    path: '/studio',
    icon: SlidersHorizontal,
    purpose: 'Change inputs, re-plan',
    startHere: 'choose a starting point or change an input, then press Run optimization. Nothing runs until you do.',
    summary: 'Build a scenario, run the optimizer on it, and compare the result with the baseline and its base scenario.',
  },
  {
    label: 'Resilience Center',
    shortLabel: 'Resilience',
    path: '/resilience',
    icon: ShieldCheck,
    purpose: 'When the grid fails',
    startHere: 'pick an outage scenario, then press Play the outage to step through it hour by hour.',
    summary: 'What keeps running when the grid fails or solar drops, and what has to be shed.',
  },
  {
    label: 'Analytics',
    shortLabel: 'Analytics',
    path: '/analytics',
    icon: ChartColumn,
    purpose: 'Compare and export',
    startHere: 'read the key findings first; each section below holds the evidence. Downloads are in Exports, at the end.',
    summary: 'The five simulated presets in depth: energy, cost, carbon and resilience, side by side, with exports.',
  },
  {
    label: 'Copilot',
    shortLabel: 'Copilot',
    path: '/copilot',
    icon: MessagesSquare,
    purpose: 'Ask why',
    startHere: 'ask a question in your own words or pick a suggested one. Every number in an answer names the field it came from.',
    summary:
      'Plain-language explanations of the simulated results, built by fixed rules from the backend’s data. Every number is shown with the field it came from.',
  },
]
