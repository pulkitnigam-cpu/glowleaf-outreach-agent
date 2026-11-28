"use client";
import Link from "next/link";
import { motion, useMotionValue, useSpring } from "motion/react";
import { useRef } from "react";

const ease = [0.25, 1, 0.5, 1] as const;

/** The page's one orchestrated load moment: headline lines rise out of a mask, then the rest settles in. */
export function HeroCopy() {
  const lines = ["Upload the roster.", "Hear back once."];
  return (
    <div>
      <h1 className="font-display text-[clamp(2.9rem,7.4vw,5.6rem)] font-semibold leading-[0.98] [font-stretch:92%]">
        {lines.map((l, i) => (
          <span key={l} className="block overflow-hidden pb-[0.08em]">
            <motion.span className="block" initial={{ y: "105%" }} animate={{ y: 0 }} transition={{ duration: 0.9, ease, delay: 0.08 + i * 0.12 }}>
              {l}
            </motion.span>
          </span>
        ))}
      </h1>
      <motion.p
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease, delay: 0.42 }}
        className="mt-7 max-w-[34rem] text-[1.12rem] leading-[1.6] text-ink-2 sm:text-[1.2rem]"
      >
        Glowleaf&apos;s outreach agent emails every creator on the list, negotiates inside the fee you approved, and sends you one summary
        within two hours. Anything that needs your call comes to you instead of being guessed.
      </motion.p>
      <motion.div
        initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease, delay: 0.52 }}
        className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4"
      >
        <MagneticLink href="/upload">Upload a roster</MagneticLink>
        <a href="#thread" className="group text-[1rem] font-medium text-ink underline decoration-line decoration-2 underline-offset-[6px] transition-colors hover:decoration-leaf">
          Follow a thread from offer to summary
        </a>
      </motion.div>
    </div>
  );
}

function MagneticLink({ href, children }: { href: string; children: React.ReactNode }) {
  const ref = useRef<HTMLAnchorElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 260, damping: 18, mass: 0.4 });
  const sy = useSpring(y, { stiffness: 260, damping: 18, mass: 0.4 });
  return (
    <motion.span style={{ x: sx, y: sy }} className="inline-block">
      <Link
        ref={ref}
        href={href}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse" || !ref.current) return;
          const r = ref.current.getBoundingClientRect();
          x.set((e.clientX - (r.left + r.width / 2)) * 0.22);
          y.set((e.clientY - (r.top + r.height / 2)) * 0.3);
        }}
        onPointerLeave={() => { x.set(0); y.set(0); }}
        className="inline-flex items-center gap-3 rounded-full bg-ink py-3.5 pl-6 pr-3.5 text-[1.02rem] font-medium text-paper shadow-[0_10px_30px_-12px_rgb(16_38_30/0.6)] transition-colors duration-200 hover:bg-leaf-2"
      >
        {children}
        <span className="grid size-7 place-items-center rounded-full bg-pollen text-ink" aria-hidden>
          <svg viewBox="0 0 16 16" className="size-3.5"><path d="M8 10.5V2.5M4.8 5.5 8 2.3l3.2 3.2M2.8 10v3.2h10.4V10" stroke="currentColor" strokeWidth="1.7" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
      </Link>
    </motion.span>
  );
}

/** Quiet scroll reveal, used on section headings only. */
export function Reveal({ children, delay = 0, y = 16 }: { children: React.ReactNode; delay?: number; y?: number }) {
  return (
    <motion.div initial={{ opacity: 0, y }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-12% 0px" }} transition={{ duration: 0.7, ease, delay }}>
      {children}
    </motion.div>
  );
}
