import Link from "next/link";

export function LeafMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <rect width="32" height="32" rx="9" fill="var(--color-ink)" />
      <path d="M9 22c0-8 5.5-13 14-13 0 8.5-5 14-13 14l-1-1Z" fill="var(--color-pollen)" />
      <path d="M10 22c3-3.5 6-6 9-8" stroke="var(--color-ink)" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="group flex items-center gap-2.5" aria-label="Glowleaf Outreach home">
      <LeafMark className="size-7 transition-transform duration-300 ease-[var(--ease-spring)] group-hover:-rotate-12" />
      <span className="font-display text-[1.15rem] font-semibold">Glowleaf</span>
      <span className="text-[0.95rem] text-ink-3">Outreach</span>
    </Link>
  );
}
