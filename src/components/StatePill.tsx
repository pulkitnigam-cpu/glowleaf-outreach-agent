"use client";
import { motion } from "motion/react";

const STYLE: Record<string, { fg: string; bg: string; label: string }> = {
  CONFIRMED: { fg: "var(--color-st-confirmed)", bg: "var(--color-st-confirmed-bg)", label: "Confirmed" },
  DECLINED: { fg: "var(--color-st-declined)", bg: "var(--color-st-declined-bg)", label: "Declined" },
  ESCALATED: { fg: "var(--color-st-escalated)", bg: "var(--color-st-escalated-bg)", label: "Escalated" },
  NO_RESPONSE: { fg: "var(--color-st-noresp)", bg: "var(--color-st-noresp-bg)", label: "No response" },
  OFFERED: { fg: "var(--color-st-open)", bg: "var(--color-st-open-bg)", label: "Offered" },
  AWAITING_CONFIRM: { fg: "var(--color-st-open)", bg: "var(--color-st-open-bg)", label: "Awaiting yes" },
  COUNTERED: { fg: "var(--color-st-open)", bg: "var(--color-st-open-bg)", label: "Countered" },
  CLARIFYING: { fg: "var(--color-st-open)", bg: "var(--color-st-open-bg)", label: "Clarifying" },
  REMINDED: { fg: "var(--color-st-open)", bg: "var(--color-st-open-bg)", label: "Reminded" },
};

export const stateLabel = (s: string) => STYLE[s]?.label ?? s;
export const stateColor = (s: string) => STYLE[s]?.fg ?? "var(--color-ink-3)";
export const isOpenState = (s: string) => ["OFFERED", "AWAITING_CONFIRM", "COUNTERED", "CLARIFYING", "REMINDED"].includes(s);

export function StatePill({ state, size = "md" }: { state: string; size?: "sm" | "md" }) {
  const s = STYLE[state] ?? STYLE.OFFERED;
  const open = isOpenState(state);
  return (
    <motion.span
      layout
      initial={false}
      animate={{ backgroundColor: s.bg, color: s.fg }}
      transition={{ duration: 0.35 }}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-medium ${size === "sm" ? "px-2 py-0.5 text-[0.75rem]" : "px-2.5 py-1 text-[0.8rem]"}`}
    >
      <span className="relative flex size-1.5">
        {open && <span className="absolute inline-flex size-full animate-ping rounded-full opacity-60" style={{ background: s.fg }} />}
        <span className="relative inline-flex size-1.5 rounded-full" style={{ background: s.fg }} />
      </span>
      {s.label}
    </motion.span>
  );
}
