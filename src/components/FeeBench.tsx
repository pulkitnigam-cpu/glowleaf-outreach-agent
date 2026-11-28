"use client";
import { AnimatePresence, motion } from "motion/react";
import NumberFlow from "@number-flow/react";
import { useId, useMemo, useState } from "react";
import { decide } from "@/lib/rules";
import { creatorBody, creatorSubject, rupees } from "@/lib/templates";
import type { Classification, CreatorRow, InviteRow } from "@/lib/types";
import { StatePill } from "./StatePill";

const MIN = 6000;
const MAX = 22000;
const STD = 10000;
const CEIL = 14000;
const pct = (v: number) => ((v - MIN) / (MAX - MIN)) * 100;
/** Native range thumbs travel inside the track by half a thumb on each side; match that. */
const pos = (v: number) => `calc(${pct(v)}% + ${14 - pct(v) * 0.28}px)`;

const creator: CreatorRow = { campaign_id: "demo", creator_id: "C001", name: "Riya Kapoor", email: "riya@example.com", niche: "Skincare", standard_fee: STD, max_fee: CEIL };

const RULE_TEXT: Record<string, string> = {
  R7: "Accepts the current offer",
  R8: "Within the approved max, and committed",
  R9: "Within the approved max, asked for a yes",
  R10: "Above max, so one counter at the max",
  R11: "Still above max after the counter",
};

export function FeeBench() {
  const [ask, setAsk] = useState(18000);
  const [commits, setCommits] = useState(false);
  const [afterCounter, setAfterCounter] = useState(false);
  const rangeId = useId();

  const outcome = useMemo(() => {
    const inv = {
      campaign_id: "demo", invite_id: "INV-001", creator_id: "C001", campaign_name: "Glow Serum Launch",
      deliverables: "1 Reel and 2 Stories", post_deadline: "2026-12-15", manager_email: "", reply_token: "",
      state: afterCounter ? "COUNTERED" : "OFFERED", last_offer: afterCounter ? CEIL : STD, final_fee: null,
      counter_used: afterCounter, clarify_used: false, reminder_used: false, last_outbound_at: null,
      last_thread_message_id: null, escalation_reason: null, evidence_message_id: null, row_order: 0, updated_at: "",
    } as InviteRow;
    const c: Classification = { intent: "fee_request", fee_inr: ask, commits, special_requests: [], opt_out: false, auto_reply: false, answer: null, confidence: 0.96 };
    const d = decide(inv, creator, c, "", "demo");
    const type = d.creatorEmail!.type;
    const body = creatorBody(type, {
      name: creator.name, campaign: inv.campaign_name, deliverables: inv.deliverables, deadline: inv.post_deadline,
      standard_fee: STD, max_fee: CEIL, last_offer: inv.last_offer!, fee: d.creatorEmail?.vars?.fee,
    }).replace(/\n\nTeam Glowleaf$/, "");
    return { rule: d.rule, state: d.state ?? inv.state, body, subject: creatorSubject("INV-001", creator.name, inv.campaign_name) };
  }, [ask, commits, afterCounter]);

  const zone = ask <= CEIL ? "inside" : "above";
  const creatorLine = commits ? `I'll do it for ${rupees(ask)}.` : `Could you do ${rupees(ask)}?`;

  return (
    <div className="relative">
      <div className="dotfield pointer-events-none absolute -inset-6 -z-10 rounded-[2rem] [mask-image:radial-gradient(closest-side,black,transparent)]" />
      <div className="rounded-[1.6rem] border border-line bg-card p-5 shadow-[0_1px_0_rgb(16_38_30/0.04),0_24px_60px_-28px_rgb(16_38_30/0.35)] sm:p-6">
        {/* Creator */}
        <div className="flex items-center gap-3">
          <div className="grid size-10 place-items-center rounded-full bg-leaf-soft font-display text-[0.95rem] font-semibold text-leaf">RK</div>
          <div className="min-w-0">
            <p className="font-medium leading-tight">Riya Kapoor</p>
            <p className="text-[0.84rem] text-ink-3">Standard {rupees(STD)}, approved up to {rupees(CEIL)}</p>
          </div>
        </div>

        {/* Rail */}
        <div className="mt-7">
          <label htmlFor={rangeId} className="text-[0.84rem] text-ink-2">Drag to set what Riya asks for</label>
          <div className="relative mt-9">
            <motion.div
              className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2"
              animate={{ left: pos(ask) }}
              transition={{ type: "spring", stiffness: 500, damping: 40, mass: 0.6 }}
            >
              <motion.div
                animate={{ backgroundColor: zone === "inside" ? "var(--color-ink)" : "var(--color-st-declined)" }}
                className="rounded-lg px-2.5 py-1 font-display text-[0.95rem] font-semibold text-paper shadow-md tnum"
              >
                <NumberFlow value={ask} format={{ style: "currency", currency: "INR", maximumFractionDigits: 0 }} locales="en-IN" />
              </motion.div>
            </motion.div>

            <div className="absolute inset-x-0 top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-full bg-line-2">
              <div className="absolute inset-y-0 left-0 bg-leaf-soft" style={{ width: `${pct(CEIL)}%` }} />
              <div className="hatch absolute inset-y-0 right-0" style={{ left: `${pct(CEIL)}%` }} />
              <motion.div className="absolute inset-y-0 left-0 bg-leaf/70" animate={{ width: `${Math.min(pct(ask), pct(CEIL))}%` }} transition={{ type: "spring", stiffness: 500, damping: 40 }} />
            </div>
            {[{ v: STD, label: "Standard" }, { v: CEIL, label: "Max" }].map((m) => (
              <div key={m.v} className="pointer-events-none absolute top-1/2 h-6 w-px -translate-y-1/2 bg-ink/50" style={{ left: pos(m.v) }} />
            ))}
            <input
              id={rangeId} type="range" min={MIN} max={MAX} step={500} value={ask}
              onChange={(e) => setAsk(Number(e.target.value))}
              aria-valuetext={`${rupees(ask)}`}
              className="bench-range"
            />
          </div>
          <div className="relative mt-1 h-9 text-[0.78rem] text-ink-3">
            {[{ v: STD, label: "Standard" }, { v: CEIL, label: "Max" }].map((m) => (
              <div key={m.v} className="absolute -translate-x-1/2 text-center leading-tight" style={{ left: pos(m.v) }}>
                <div className="text-ink-2">{m.label}</div>
                <div className="tnum">{rupees(m.v)}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Controls */}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Segmented value={commits ? "commit" : "ask"} onChange={(v) => setCommits(v === "commit")}
            options={[{ value: "ask", label: "Asking" }, { value: "commit", label: "Committing" }]} />
          <Toggle checked={afterCounter} onChange={setAfterCounter} label="We already countered" />
        </div>

        {/* Exchange */}
        <div className="mt-5 space-y-2.5">
          <div className="flex justify-end">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p key={creatorLine} layout
                initial={{ opacity: 0, y: 6, filter: "blur(4px)" }} animate={{ opacity: 1, y: 0, filter: "blur(0px)" }} exit={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                transition={{ duration: 0.22 }}
                className="max-w-[85%] rounded-2xl rounded-br-md bg-paper-2 px-3.5 py-2 text-[0.93rem]">
                {creatorLine}
              </motion.p>
            </AnimatePresence>
          </div>
          <motion.div layout className="rounded-2xl rounded-bl-md border border-line bg-paper/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="truncate text-[0.78rem] text-ink-3">{outcome.subject}</p>
              <StatePill state={outcome.state} size="sm" />
            </div>
            <AnimatePresence mode="wait" initial={false}>
              <motion.p key={outcome.body}
                initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}
                className="mt-2 text-[0.95rem] leading-relaxed">
                {highlightFees(outcome.body, outcome.state === "CONFIRMED")}
              </motion.p>
            </AnimatePresence>
            <p className="mt-3 text-[0.78rem] text-ink-3">
              Rule {outcome.rule}: {RULE_TEXT[outcome.rule] ?? ""}
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function highlightFees(text: string, mark: boolean) {
  const parts = text.split(/(₹[0-9,]+)/g);
  return parts.map((p, i) => (p.startsWith("₹") ? <span key={i} className={`tnum font-semibold ${mark ? "highlight" : ""}`}>{p}</span> : <span key={i}>{p}</span>));
}

export function Segmented<T extends string>({ value, onChange, options, layoutKey = "seg" }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; count?: number }[]; layoutKey?: string;
}) {
  return (
    <div role="radiogroup" className="inline-flex rounded-full bg-paper-2 p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button key={o.value} role="radio" aria-checked={active} onClick={() => onChange(o.value)}
            className={`relative rounded-full px-3.5 py-1.5 text-[0.86rem] transition-colors ${active ? "text-ink" : "text-ink-3 hover:text-ink-2"}`}>
            {active && <motion.span layoutId={`${layoutKey}-pill`} className="absolute inset-0 rounded-full bg-card shadow-[0_1px_2px_rgb(16_38_30/0.12)]" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
            <span className="relative flex items-center gap-1.5">
              {o.label}
              {o.count !== undefined && <span className="tnum text-[0.78rem] text-ink-3">{o.count}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="group inline-flex items-center gap-2 text-[0.86rem] text-ink-2">
      <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${checked ? "bg-leaf" : "bg-line"}`}>
        <motion.span layout transition={{ type: "spring", stiffness: 600, damping: 34 }} className={`size-4 rounded-full bg-card shadow ${checked ? "ml-auto" : ""}`} />
      </span>
      {label}
    </button>
  );
}
