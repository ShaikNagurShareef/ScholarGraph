export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#2447D6" />
      <path d="M10 11.5L16 8l6 3.5M10 11.5V20l6 3.5m-6-12L16 15m6-3.5V20l-6 3.5m6-12L16 15m0 0v8.5" stroke="#fff" strokeOpacity=".45" strokeWidth="1.4" />
      <circle cx="16" cy="8" r="2.2" fill="#fff" />
      <circle cx="10" cy="11.5" r="2.2" fill="#fff" />
      <circle cx="22" cy="11.5" r="2.2" fill="#fff" />
      <circle cx="16" cy="15" r="2.6" fill="#AFC3FF" />
      <circle cx="10" cy="20" r="2.2" fill="#fff" />
      <circle cx="22" cy="20" r="2.2" fill="#fff" />
      <circle cx="16" cy="23.5" r="2.2" fill="#fff" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <Logo />
      <span className="text-[15px] font-semibold tracking-tight text-ink-900">ScholarGraph</span>
    </span>
  );
}
