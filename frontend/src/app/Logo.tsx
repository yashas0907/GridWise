/**
 * GridWise mark: three supply nodes feeding one campus bus, the shape of the product's
 * energy-flow model. Also used as the favicon (public/favicon.svg).
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#111A2C" stroke="rgba(148,163,184,0.22)" />
      <path d="M9 10.5 16 16M9 21.5 16 16M16 16h7.5" stroke="#22D3EE" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="9" cy="10.5" r="2.25" fill="#FBBF24" />
      <circle cx="9" cy="21.5" r="2.25" fill="#60A5FA" />
      <circle cx="16" cy="16" r="2.5" fill="#E6EDF7" />
      <circle cx="23.5" cy="16" r="2.25" fill="#34D399" />
    </svg>
  )
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight text-fg">GridWise</span>
    </span>
  )
}
