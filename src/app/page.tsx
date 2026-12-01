import Link from "next/link";
import { SiteHeader } from "@/components/SiteHeader";
import { SmoothScroll } from "@/components/SmoothScroll";
import { FeeBench } from "@/components/FeeBench";
import { ThreadStory } from "@/components/ThreadStory";
import { HeroCopy, Reveal } from "@/components/HeroCopy";
import { LeafMark } from "@/components/Logo";

const NEVER = [
  { lead: "Agree a fee above the max you set.", body: "Fee decisions live in code. The language model only reads replies; it never sees your fee limits." },
  { lead: "Decide exclusivity or ad rights for you.", body: "If a creator asks for something the brief doesn't cover, you get an ESCALATION email with their words quoted. Nothing is agreed or refused." },
  { lead: "Chase anyone more than once.", body: "One reminder, one clarification and one counter per creator, at most. Silence after the reminder is recorded as no response." },
  { lead: "Email someone who asked it to stop.", body: "An opt-out is permanent across every future campaign. Not even a goodbye goes out." },
  { lead: "Contact creators from a broken file.", body: "A missing sheet, an unknown creator or a blank email stops the upload. You get the full list of problems and creators get nothing." },
  { lead: "Count a vague reply as a yes.", body: "\"Sounds good, let me check\" gets one clarifying question. A deal needs a clear yes to a specific fee, and that reply is kept as evidence." },
];

const BEFORE_AFTER = [
  { label: "Time to lock a campaign", before: "About 9 days of email by hand", after: "One summary within 2 hours of upload" },
  { label: "Deals above the approved rate", before: "About 1 in 4", after: "None. The max is a hard ceiling" },
  { label: "Knowing who's still pending", before: "A spreadsheet and memory", after: "Every invite ends confirmed, declined, escalated or no response" },
];

export default function Home() {
  return (
    <>
      <SmoothScroll />
      <SiteHeader />
      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-[1240px] grid-cols-1 items-center gap-14 px-5 pb-20 pt-10 sm:px-8 sm:pt-16 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-16 lg:pb-28">
          <HeroCopy />
          <Reveal delay={0.35} y={28}>
            <FeeBench />
          </Reveal>
        </section>

        {/* Before / after */}
        <section className="border-y border-line bg-card/60">
          <div className="mx-auto max-w-[1240px] px-5 py-14 sm:px-8 sm:py-20">
            <Reveal>
              <h2 className="font-display max-w-[22ch] text-[2rem] font-semibold leading-[1.08] sm:text-[2.6rem]">
                The manager uploads one file and hears back once.
              </h2>
            </Reveal>
            <div className="mt-10" role="table" aria-label="Negotiating by hand compared with the outreach agent">
              <div role="row" className="hidden grid-cols-[30%_1fr_1fr] gap-6 pb-3 text-[0.86rem] text-ink-3 md:grid">
                <span role="columnheader"><span className="sr-only">Measure</span></span>
                <span role="columnheader">Negotiating by hand</span>
                <span role="columnheader">With the outreach agent</span>
              </div>
              {BEFORE_AFTER.map((r) => (
                <div key={r.label} role="row" className="grid gap-1.5 border-t border-line py-5 md:grid-cols-[30%_1fr_1fr] md:gap-6">
                  <span role="rowheader" className="text-[1rem] font-medium">{r.label}</span>
                  <span role="cell" className="text-[1rem] text-ink-3">
                    <span className="mr-1.5 text-[0.82rem] md:hidden">By hand:</span>
                    <span className="line-through decoration-ink-3/40">{r.before}</span>
                  </span>
                  <span role="cell" className="text-[1.05rem] text-ink">
                    <span className="mr-1.5 text-[0.82rem] text-leaf md:hidden">With the agent:</span>
                    {r.after}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Scrollytelling thread */}
        <section id="how" className="pt-20 sm:pt-28">
          <div className="mx-auto max-w-[1240px] px-5 sm:px-8">
            <Reveal>
              <h2 className="font-display max-w-[20ch] text-[2rem] font-semibold leading-[1.08] sm:text-[2.6rem]">
                One creator&apos;s thread, start to finish
              </h2>
              <p className="mt-4 max-w-[56ch] text-[1.06rem] leading-relaxed text-ink-2">
                Scroll to follow a real negotiation path. Every email comes from a fixed template and passes one send check before it leaves.
              </p>
            </Reveal>
          </div>
          <div className="mt-12">
            <ThreadStory />
          </div>
        </section>

        {/* Never */}
        <section className="mx-auto max-w-[1240px] px-5 py-20 sm:px-8 sm:py-28">
          <Reveal>
            <h2 className="font-display max-w-[22ch] text-[2rem] font-semibold leading-[1.08] sm:text-[2.6rem]">What the agent will never do</h2>
          </Reveal>
          <div className="mt-12 grid gap-x-16 gap-y-10 md:grid-cols-2">
            {NEVER.map((n, i) => (
              <Reveal key={n.lead} delay={(i % 2) * 0.06}>
                <div className="flex gap-4">
                  <svg viewBox="0 0 20 20" className="mt-1 size-5 shrink-0 text-st-declined" aria-hidden>
                    <circle cx="10" cy="10" r="8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M4.5 15.5 15.5 4.5" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                  <div>
                    <p className="text-[1.12rem] font-medium leading-snug">{n.lead}</p>
                    <p className="mt-1.5 text-[0.98rem] leading-relaxed text-ink-2">{n.body}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        {/* What lands in your inbox */}
        <section className="bg-ink text-paper">
          <div className="mx-auto grid max-w-[1240px] gap-12 px-5 py-20 sm:px-8 sm:py-28 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
            <Reveal>
              <h2 className="font-display text-[2rem] font-semibold leading-[1.08] sm:text-[2.6rem]">Two kinds of email reach you. That&apos;s all.</h2>
              <p className="mt-5 max-w-[46ch] text-[1.04rem] leading-relaxed text-paper/70">
                An escalation when a creator asks for something only you can decide, and one summary when every invitation has an outcome.
                The summary always arrives within two hours of the upload.
              </p>
              <div className="mt-9 flex flex-wrap gap-3">
                <Link href="/upload" className="rounded-full bg-pollen px-5 py-3 font-medium text-ink transition-transform duration-200 hover:-translate-y-0.5 active:translate-y-0">Upload a roster</Link>
                <a href="/Glowleaf_Input_Template.xlsx" download className="rounded-full border border-paper/25 px-5 py-3 font-medium text-paper transition-colors hover:border-paper/60">Download the template</a>
              </div>
            </Reveal>
            <div className="space-y-4">
              <Reveal delay={0.05}>
                <MailCard subject="ESCALATION [INV-007]" lines={[
                  "Creator: Meera Iyer (meera@example.com) | Campaign: Glow Serum Launch | Current offer: ₹10,000",
                  "Request: \"Happy to do it if I'm your only skincare creator this month.\"",
                  "Needs your decision. Nothing has been agreed or refused.",
                ]} />
              </Reveal>
              <Reveal delay={0.12}>
                <MailCard subject="Creator outreach summary" mono lines={[
                  "INV-001 | CONFIRMED | 12000", "INV-002 | DECLINED | -", "INV-003 | NO_RESPONSE | -", "INV-004 | ESCALATED | -", "INV-005 | CONFIRMED | 10000",
                ]} />
              </Reveal>
            </div>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-[1240px] flex-col gap-4 px-5 py-10 text-[0.88rem] text-ink-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5"><LeafMark className="size-5" /> Glowleaf Outreach, Mumbai</div>
        <p>Creators are contacted by email only. Fees are set by Glowleaf, never by the agent. <a href="/privacy" className="underline decoration-line underline-offset-4 hover:text-ink">Privacy policy</a></p>
      </footer>
    </>
  );
}

function MailCard({ subject, lines, mono }: { subject: string; lines: string[]; mono?: boolean }) {
  return (
    <div className="rounded-2xl bg-paper/[0.06] p-5 ring-1 ring-paper/10 transition-colors duration-300 hover:bg-paper/[0.09]">
      <div className="flex items-center justify-between gap-3 text-[0.82rem] text-paper/55">
        <span>To: manager@glowleaf.in</span>
        <span>From: Glowleaf Outreach</span>
      </div>
      <p className="mt-2 font-medium">{subject}</p>
      <div className={`mt-3 space-y-1.5 ${mono ? "font-mono text-[0.9rem]" : "text-[0.95rem] leading-relaxed"} text-paper/85`}>
        {lines.map((l) => <p key={l}>{l}</p>)}
      </div>
    </div>
  );
}
