"use client";
import { AnimatePresence, motion, useInView, useScroll, useSpring } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { creatorBody, creatorSubject } from "@/lib/templates";

type Msg = { from: "us" | "them" | "summary"; at: string; text: string; tag?: string };

const V = { name: "Arjun Mehta", campaign: "Glow Serum Launch", deliverables: "1 Reel and 2 Stories", deadline: "2026-12-15", standard_fee: 10000, max_fee: 14000, last_offer: 10000 };
const strip = (s: string) => s.replace(/\n\nTeam Glowleaf$/, "");

const MESSAGES: Msg[] = [
  { from: "us", at: "10:00", tag: "Offer", text: strip(creatorBody("offer", V)) },
  { from: "them", at: "10:07", text: "My rate for a Reel is ₹18,000." },
  { from: "us", at: "10:07", tag: "Counter", text: strip(creatorBody("counter", V)) },
  { from: "them", at: "10:19", text: "Other brands pay me 20k. My audience converts really well." },
  { from: "us", at: "10:19", tag: "Decline", text: strip(creatorBody("decline_above_max", V)) },
  { from: "summary", at: "11:02", text: "INV-004 | DECLINED | -" },
];

const STEPS = [
  { show: 1, title: "Every creator gets an offer at their standard fee", body: "As soon as the roster is uploaded, each creator gets one email at the standard fee on file. Replies come back to an address unique to that invitation, so nothing gets crossed." },
  { show: 3, title: "Above the max, it counters once, at the max", body: "Arjun asks for ₹18,000 against an approved ₹14,000. The agent comes back once with ₹14,000. It never splits the difference and never goes higher." },
  { show: 5, title: "Arguments don't move the ceiling", body: "Audience size, other brands, urgency: none of it changes the limit, because fees are decided in code, not by the language model. Still above max after the counter means a polite no." },
  { show: 6, title: "And it's accounted for in your summary", body: "When every invitation has an outcome, you get one email with one line per invite, in file order. Nothing is left as \"still being chased\"." },
];

export function ThreadStory() {
  const [active, setActive] = useState(0);
  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: section, offset: ["start center", "end center"] });
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });
  const visible = MESSAGES.slice(0, STEPS[active].show);

  return (
    <section ref={section} id="thread" className="relative mx-auto grid max-w-[1240px] grid-cols-1 gap-10 px-5 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-20">
      {/* Sticky thread */}
      <div className="sticky top-20 z-10 self-start lg:top-28">
        <div className="overflow-hidden rounded-[1.4rem] border border-line bg-card shadow-[0_24px_60px_-34px_rgb(16_38_30/0.4)]">
          <div className="flex items-center justify-between gap-3 border-b border-line-2 px-5 py-3.5">
            <p className="truncate text-[0.86rem] font-medium">{creatorSubject("INV-004", V.name, V.campaign)}</p>
            <span className="shrink-0 text-[0.78rem] text-ink-3 tnum">{visible.length} of {MESSAGES.length}</span>
          </div>
          <motion.div className="h-0.5 origin-left bg-leaf" style={{ scaleX: progress }} />
          <div className="flex max-h-[44vh] min-h-[16rem] flex-col justify-end gap-3 overflow-hidden p-4 sm:p-5 lg:max-h-none lg:min-h-[30rem]">
            <AnimatePresence initial={false}>
              {visible.map((m, i) => (
                <motion.div key={i} layout
                  initial={{ opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10 }}
                  transition={{ type: "spring", stiffness: 380, damping: 32 }}
                  className={m.from === "them" ? "flex justify-end" : "flex"}>
                  {m.from === "summary" ? (
                    <div className="w-full rounded-xl bg-ink px-4 py-3 text-paper">
                      <p className="text-[0.78rem] text-paper/60">Creator outreach summary, {m.at}</p>
                      <p className="mt-1 font-mono text-[0.92rem]">{m.text}</p>
                    </div>
                  ) : (
                    <div className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-[0.92rem] leading-relaxed ${m.from === "them" ? "rounded-br-md bg-paper-2" : "rounded-bl-md border border-line bg-paper/50"}`}>
                      <p className="mb-0.5 text-[0.74rem] text-ink-3">{m.from === "us" ? `Glowleaf, ${m.tag?.toLowerCase()}` : V.name}, {m.at}</p>
                      {m.text.split(/(\*[^*]+\*)/g).map((part, k) => (/^\*[^*]+\*$/.test(part) ? <em key={k}>{part.slice(1, -1)}</em> : part))}
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Narrative steps */}
      <div className="relative">
        {STEPS.map((s, i) => (
          <Step key={i} index={i} active={active === i} onEnter={() => setActive(i)} {...s} />
        ))}
      </div>
    </section>
  );
}

function Step({ index, title, body, active, onEnter }: { index: number; title: string; body: string; active: boolean; onEnter: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-45% 0px -45% 0px" });
  useEffect(() => { if (inView) onEnter(); }, [inView, onEnter]);
  return (
    <div ref={ref} className="flex min-h-[62vh] items-center py-10 first:pt-0 lg:min-h-[78vh]">
      <motion.div animate={{ opacity: active ? 1 : 0.32 }} transition={{ duration: 0.35 }} className="max-w-[30rem]">
        <p className="text-[0.86rem] text-leaf tnum">Step {index + 1} of {STEPS.length}</p>
        <h3 className="font-display mt-2 text-[1.7rem] font-semibold leading-[1.12] sm:text-[2rem]">{title}</h3>
        <p className="mt-4 text-[1.04rem] leading-[1.65] text-ink-2">{body}</p>
      </motion.div>
    </div>
  );
}
