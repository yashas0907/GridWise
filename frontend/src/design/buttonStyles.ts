/**
 * The two button weights. Primary is the one action a workspace is built around (one per page),
 * in the brand gold; everything else is secondary and neutral. A disabled primary loses the gold
 * entirely, so "nothing to run" never looks like an invitation.
 */
export const PRIMARY_BUTTON =
  'touch-target inline-flex items-center justify-center gap-2 rounded-control border border-brand-edge bg-brand px-4 py-2 text-sm font-semibold text-on-brand transition-[filter,background-color] hover:brightness-105 disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-600 disabled:text-fg-muted'

export const SECONDARY_BUTTON =
  'touch-target inline-flex items-center justify-center gap-1.5 rounded-control border border-line-strong px-3 py-2 text-sm font-medium text-fg transition-colors hover:bg-surface-700 disabled:cursor-not-allowed disabled:opacity-50'
