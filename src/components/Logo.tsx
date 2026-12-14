export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <path d="M9 22 16 10l7 12" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="16" cy="22" r="2" fill="#fff" />
    </svg>
  );
}

export function Logo({ small, light }: { small?: boolean; light?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <LogoMark size={small ? 30 : 40} />
      <span className={`truncate font-bold tracking-tight ${small ? "text-base" : "text-xl"} ${light ? "text-white" : ""}`}>ClassCollect</span>
    </div>
  );
}
