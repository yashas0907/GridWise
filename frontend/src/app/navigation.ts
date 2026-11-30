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
    purpose: 'The day at a glance',
    startHere: 'pick a scenario at the top (a normal day, a blackout, a cloudy day…). Every page then shows that same scenario.',
    summary: 'How much GridWise saves on this campus today, compared with running it without GridWise.',
  },
  {
    label: 'Digital Twin',
    shortLabel: 'Twin',
    path: '/twin',
    icon: Network,
    purpose: 'Watch the power flow',
    startHere: 'press Play under the campus to watch the day, or click any building or machine to see what it is doing.',
    summary: 'A live-looking model of the campus: watch power flow from the grid, solar panels and battery to the buildings, hour by hour.',
  },
  {
    label: 'Optimization Studio',
    shortLabel: 'Studio',
    path: '/studio',
    icon: SlidersHorizontal,
    purpose: 'Try your own what-ifs',
    startHere: 'pick a starting point, move a slider (a bigger battery, more solar…), then press Run optimization.',
    summary: 'Change the campus (battery size, solar, prices, outages) and let GridWise make a new plan for it.',
  },
  {
    label: 'Resilience Center',
    shortLabel: 'Resilience',
    path: '/resilience',
    icon: ShieldCheck,
    purpose: 'When the grid fails',
    startHere: 'pick a blackout scenario, then press Play the outage to watch it hour by hour.',
    summary: 'What happens in a blackout or on a cloudy day: which buildings stay powered, and what has to be paused.',
  },
  {
    label: 'Analytics',
    shortLabel: 'Analytics',
    path: '/analytics',
    icon: ChartColumn,
    purpose: 'Compare and export',
    startHere: 'read the key findings first; the charts below back them up. Downloads are at the end.',
    summary: 'All five scenarios side by side: energy, money, carbon and blackout protection, with downloads.',
  },
  {
    label: 'Copilot',
    shortLabel: 'Copilot',
    path: '/copilot',
    icon: MessagesSquare,
    purpose: 'Ask why',
    startHere: 'ask a question in your own words, or tap a suggested one.',
    summary:
      'Ask “why?” about anything you see and get a plain-English answer. Every number links back to where it came from.',
  },
]
