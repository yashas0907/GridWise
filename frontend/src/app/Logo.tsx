/**
 * GridWise mark: three supply nodes feeding one campus bus, the shape of the product's
 * energy-flow model. Also used as the favicon (public/favicon.svg).
 */
/**
 * Mark colours, in the brand palette with their meanings: solar gold, grid verdigris, the ivory
 * campus bus, and sage for the optimized output. The landing and the app share one mark.
 */
const MARK = {
  app: { plate: '#110D13', line: '#F5EDE3', solar: '#F2B544', grid: '#57BDB2', bus: '#F5EDE3', out: '#B2D86B' },
  landing: { plate: '#110D13', line: '#F5EDE3', solar: '#F2B544', grid: '#57BDB2', bus: '#F5EDE3', out: '#B2D86B' },
} as const

export function LogoMark({ size = 28, palette = 'landing' }: { size?: number; palette?: keyof typeof MARK }) {
  const c = MARK[palette]
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="4" fill={c.plate} />
      <path d="M9 10.5 16 16M9 21.5 16 16M16 16h7.5" stroke={c.line} strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="9" cy="10.5" r="2.25" fill={c.solar} />
      <circle cx="9" cy="21.5" r="2.25" fill={c.grid} />
      <circle cx="16" cy="16" r="2.5" fill={c.bus} />
      <circle cx="23.5" cy="16" r="2.25" fill={c.out} />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark palette="app" />
      <span className="font-display text-[19px] font-semibold tracking-[-0.01em] text-fg">GridWise</span>
    </span>
  )
}
