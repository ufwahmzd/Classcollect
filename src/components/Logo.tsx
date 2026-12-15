/** Midnight navy tile with a cloud-white mark; inverted on dark backgrounds. */
export function LogoMark({ size = 40, light }: { size?: number; light?: boolean }) {
  const tile = light ? "#f3f6fa" : "#0b1a33", mark = light ? "#0b1a33" : "#f3f6fa";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill={tile} />
      <path d="M9 22 16 10l7 12" fill="none" stroke={mark} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="22" r="2" fill={mark} />
    </svg>
  );
}

export function Logo({ small, light }: { small?: boolean; light?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <LogoMark size={small ? 30 : 40} light={light} />
      <span className={`truncate font-bold tracking-tight ${small ? "text-base" : "text-xl"} ${light ? "text-white" : ""}`}>ClassCollect</span>
    </div>
  );
}
