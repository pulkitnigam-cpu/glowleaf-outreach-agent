"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useMotionValueEvent, useScroll } from "motion/react";
import { useState } from "react";
import { Logo } from "./Logo";

const NAV = [
  { href: "/#how", label: "How it works" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/connect", label: "Email account" },
];

export function SiteHeader() {
  const { scrollY } = useScroll();
  const [compact, setCompact] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => setCompact(y > 24));
  const path = usePathname();

  return (
    <header className="sticky top-0 z-40">
      <motion.div
        animate={{
          backgroundColor: compact ? "rgba(243,246,241,0.82)" : "rgba(243,246,241,0)",
          borderColor: compact ? "rgba(213,224,215,1)" : "rgba(213,224,215,0)",
          paddingTop: compact ? 10 : 18,
          paddingBottom: compact ? 10 : 18,
        }}
        transition={{ duration: 0.25, ease: [0.25, 1, 0.5, 1] }}
        className="border-b backdrop-blur-md"
      >
        <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-4 px-5 sm:px-8">
          <Logo />
          <nav className="flex items-center gap-1 sm:gap-2">
            {NAV.map((n) => {
              const active = n.href === path;
              return (
                <Link key={n.href} href={n.href}
                  className={`relative hidden rounded-full px-3.5 py-2 text-[0.92rem] transition-colors sm:block ${active ? "text-ink" : "text-ink-2 hover:text-ink"}`}>
                  {active && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-full bg-paper-2" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                  <span className="relative">{n.label}</span>
                </Link>
              );
            })}
            <Link href="/upload"
              className="ml-1 rounded-full bg-ink px-4 py-2 text-[0.92rem] font-medium text-paper transition-[background-color,transform] duration-200 hover:bg-leaf-2 active:scale-[0.97]">
              Upload roster
            </Link>
          </nav>
        </div>
      </motion.div>
    </header>
  );
}
