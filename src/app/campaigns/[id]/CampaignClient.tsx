"use client";
import Link from "next/link";
import NumberFlow from "@number-flow/react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Segmented } from "@/components/FeeBench";
import { StatePill, isOpenState, stateColor, stateLabel } from "@/components/StatePill";
import { formatDeadline, rupees } from "@/lib/templates";
import { OutboxItem, OutboxPanel, OverrideForm, outboxTypeLabel, type OutboxView } from "./HumanControls";

export interface InviteView {
  invite_id: string; creator_id: string; campaign_name: string; deliverables: string; post_deadline: string; manager_email: string;
  state: string; last_offer: number | null; final_fee: number | null; counter_used: boolean; clarify_used: boolean; reminder_used: boolean;
  last_outbound_at: string | null; escalation_reason: string | null; row_order: number; updated_at: string;
  name: string; email: string; niche: string | null; standard_fee: number; max_fee: number;
}
interface MessageView { id: string; invite_id: string; direction: "in" | "out"; email_type: string; round: number; subject: string; body: string; to_addresses: string[]; created_at: string }
interface EventView { id: string; invite_id: string | null; kind: string; payload: Record<string, any>; actor: "system" | "manager"; created_at: string }
export interface Detail {
  campaign: { id: string; file_name: string; uploaded_at: string; status: string; manager_emails: string[]; summary_sent: boolean };
  invites: InviteView[]; messages: MessageView[]; events: EventView[]; outbox: OutboxView[];
  config: { dryRun: boolean; hardCutoffMin: number; reminderAfterMin: number; noResponseAfterMin: number; vetoMin: number };
}

const FINAL = ["CONFIRMED", "DECLINED", "ESCALATED", "NO_RESPONSE"];
const SEGMENTS = [
  { key: "CONFIRMED", label: "Confirmed" },
  { key: "ESCALATED", label: "Escalated" },
  { key: "DECLINED", label: "Declined" },
  { key: "NO_RESPONSE", label: "No response" },
  { key: "OPEN", label: "In negotiation" },
] as const;
type Filter = "all" | "open" | "CONFIRMED" | "ESCALATED" | "DECLINED" | "NO_RESPONSE";

const time = (d: string | Date) => new Date(d).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
function ago(d: string | null, now: number) {
  if (!d) return "";
  const m = Math.max(0, Math.round((now - new Date(d).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  return `${Math.floor(m / 60)} h ${m % 60} min ago`;
}

export function CampaignClient({ id, initial }: { id: string; initial: Detail }) {
  const [data, setData] = useState<Detail>(initial);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/campaigns/${id}`, { cache: "no-store" });
    if (res.ok) setData(await res.json());
  }, [id]);

  useEffect(() => {
    const live = data.campaign.status === "ACTIVE";
    const t = setInterval(() => { setNow(Date.now()); if (live) refresh(); }, 3000);
    return () => clearInterval(t);
  }, [data.campaign.status, refresh]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { CONFIRMED: 0, ESCALATED: 0, DECLINED: 0, NO_RESPONSE: 0, OPEN: 0 };
    for (const i of data.invites) c[FINAL.includes(i.state) ? i.state : "OPEN"]++;
    return c;
  }, [data.invites]);
  const total = data.invites.length;
  const spend = data.invites.filter((i) => i.state === "CONFIRMED").reduce((s, i) => s + (i.final_fee ?? 0), 0);

  const shown = data.invites.filter((i) => {
    if (filter === "open" && !isOpenState(i.state)) return false;
    if (filter !== "all" && filter !== "open" && i.state !== filter) return false;
    const qq = query.trim().toLowerCase();
    return !qq || `${i.invite_id} ${i.name} ${i.email} ${i.niche ?? ""}`.toLowerCase().includes(qq);
  });

  const names = [...new Set(data.invites.map((i) => i.campaign_name))].join(", ");
  const summary = data.messages.find((m) => m.email_type === "summary");
  const open = data.invites.find((i) => i.invite_id === openId) ?? null;
  const pending = (data.outbox ?? []).filter((o) => o.status === "PENDING");

  return (
    <main className="mx-auto max-w-[1240px] px-5 pb-28 pt-6 sm:px-8 sm:pt-10">
      <Link href="/campaigns" className="text-[0.9rem] text-ink-3 transition-colors hover:text-ink">All campaigns</Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-8">
        <div className="min-w-0">
          <h1 className="font-display text-[2.3rem] font-semibold leading-[1.04] sm:text-[3rem]">{names || "Campaign"}</h1>
          <p className="mt-2 text-[0.95rem] text-ink-3">
            {data.campaign.file_name}, uploaded {time(data.campaign.uploaded_at)}. Reports to {data.campaign.manager_emails.join(", ")}.
          </p>
        </div>
        <DeadlineRing uploadedAt={data.campaign.uploaded_at} cutoffMin={data.config.hardCutoffMin} now={now} summaryAt={summary?.created_at ?? null} />
      </div>

      {/* Distribution */}
      <section className="mt-10 rounded-[1.4rem] border border-line bg-card p-5 sm:p-6" aria-label="Where every invitation stands">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <p className="text-[1.02rem]">
            <span className="font-display text-[1.6rem] font-semibold tnum"><NumberFlow value={total - counts.OPEN} /></span>
            <span className="text-ink-3"> of {total} invitations settled</span>
          </p>
          <p className="text-[0.98rem] text-ink-2">
            Agreed so far <span className={`font-semibold text-ink tnum ${spend ? "highlight" : ""}`}>{rupees(spend)}</span> across {counts.CONFIRMED} deal{counts.CONFIRMED === 1 ? "" : "s"}
          </p>
        </div>
        <div className="mt-4 flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-line-2">
          {SEGMENTS.map((s) => counts[s.key] > 0 && (
            <motion.div key={s.key} layout initial={{ width: 0 }} animate={{ width: `${(counts[s.key] / Math.max(total, 1)) * 100}%` }}
              transition={{ type: "spring", stiffness: 160, damping: 26 }}
              className={s.key === "OPEN" ? "bg-st-open/35" : ""}
              style={s.key === "OPEN" ? undefined : { background: stateColor(s.key) }} title={`${s.label}: ${counts[s.key]}`} />
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-[0.9rem]">
          {SEGMENTS.map((s) => (
            <span key={s.key} className="flex items-center gap-2 text-ink-2">
              <span className="size-2.5 rounded-full" style={{ background: s.key === "OPEN" ? "color-mix(in srgb, var(--color-st-open) 35%, transparent)" : stateColor(s.key) }} />
              {s.label} <span className="font-medium text-ink tnum"><NumberFlow value={counts[s.key]} /></span>
            </span>
          ))}
        </div>
      </section>

      {/* Summary */}
      <AnimatePresence>
        {summary && (
          <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="mt-6 grid gap-6 rounded-[1.4rem] bg-ink p-6 text-paper sm:grid-cols-[0.8fr_1.2fr] sm:p-7">
            <div>
              <p className="font-display text-[1.5rem] font-semibold">Summary sent at {time(summary.created_at)}</p>
              <p className="mt-2 text-[0.95rem] text-paper/70">To {summary.to_addresses.join(", ")}. Every invitation is accounted for, in file order.</p>
              <CopyButton text={summary.body} />
            </div>
            <pre className="overflow-x-auto rounded-xl bg-paper/[0.06] p-4 font-mono text-[0.9rem] leading-7 text-paper/90 ring-1 ring-paper/10">{summary.body}</pre>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Veto queue */}
      <OutboxPanel items={pending} names={Object.fromEntries(data.invites.map((i) => [i.invite_id, i.name]))} vetoMin={data.config.vetoMin} onChanged={refresh} />

      {/* Controls */}
      <div className="mt-10 flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-full overflow-x-auto">
          <Segmented<Filter> layoutKey="filter" value={filter} onChange={setFilter} options={[
            { value: "all", label: "All", count: total },
            { value: "open", label: "Open", count: counts.OPEN },
            { value: "CONFIRMED", label: "Confirmed", count: counts.CONFIRMED },
            { value: "ESCALATED", label: "Escalated", count: counts.ESCALATED },
            { value: "DECLINED", label: "Declined", count: counts.DECLINED },
            { value: "NO_RESPONSE", label: "No response", count: counts.NO_RESPONSE },
          ]} />
        </div>
        <div className="flex items-center gap-3">
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a creator or invite" aria-label="Find a creator or invite"
            className="w-56 rounded-full border border-line bg-card px-4 py-2 text-[0.92rem] outline-none transition-colors placeholder:text-ink-3 focus:border-leaf" />
          {data.config.dryRun && data.campaign.status === "ACTIVE" && <RunTimers onDone={refresh} />}
        </div>
      </div>

      {/* Invites */}
      <div className="mt-5 overflow-hidden rounded-[1.4rem] border border-line bg-card">
        <div className="hidden grid-cols-[6.5rem_minmax(0,1.6fr)_9.5rem_minmax(0,1fr)_5.5rem_8.5rem] gap-4 border-b border-line-2 px-5 py-3 text-[0.82rem] text-ink-3 md:grid">
          <span>Invite</span><span>Creator</span><span>Status</span><span>Fee</span><span>Steps used</span><span className="text-right">Last email</span>
        </div>
        <LayoutGroup>
          <ul>
            <AnimatePresence initial={false}>
              {shown.map((i) => (
                <motion.li key={i.invite_id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", stiffness: 400, damping: 36 }}
                  className="border-b border-line-2 last:border-0">
                  <button onClick={() => setOpenId(i.invite_id)}
                    className="grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1.5 px-5 py-4 text-left transition-colors hover:bg-paper/70 md:grid-cols-[6.5rem_minmax(0,1.6fr)_9.5rem_minmax(0,1fr)_5.5rem_8.5rem]">
                    <span className="text-[0.9rem] font-medium tnum text-ink-2 md:text-ink">{i.invite_id}</span>
                    <span className="order-first col-span-2 min-w-0 md:order-none md:col-span-1">
                      <span className="block truncate font-medium">{i.name}</span>
                      <span className="block truncate text-[0.85rem] text-ink-3">
                        {pending.some((p) => p.invite_id === i.invite_id)
                          ? <span className="text-ink-2">{outboxTypeLabel(pending.find((p) => p.invite_id === i.invite_id)!.email_type)} waiting to send</span>
                          : i.niche || i.email}
                      </span>
                    </span>
                    <span className="justify-self-end md:justify-self-start"><StatePill state={i.state} /></span>
                    <span className="text-[0.95rem] tnum">
                      {i.state === "CONFIRMED" && i.final_fee != null
                        ? <span className="highlight font-semibold">{rupees(i.final_fee)}</span>
                        : i.state === "ESCALATED" ? <span className="text-st-escalated">Needs your decision</span>
                        : FINAL.includes(i.state) ? <span className="text-ink-3">-</span>
                        : <span className="text-ink-2">Offered {rupees(i.last_offer ?? i.standard_fee)}</span>}
                    </span>
                    <StepDots inv={i} />
                    <span className="hidden text-right text-[0.85rem] text-ink-3 md:block">{ago(i.last_outbound_at, now)}</span>
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </LayoutGroup>
        {shown.length === 0 && <p className="px-5 py-12 text-center text-ink-3">No invitations match this filter.</p>}
      </div>

      <InviteDrawer invite={open} data={data} onClose={() => setOpenId(null)} onChanged={refresh} />
    </main>
  );
}

function StepDots({ inv }: { inv: InviteView }) {
  const steps = [
    { used: inv.counter_used, label: "Counter", glyph: "₹" },
    { used: inv.clarify_used, label: "Clarification", glyph: "?" },
    { used: inv.reminder_used, label: "Reminder", glyph: "R" },
  ];
  return (
    <span className="hidden items-center gap-1.5 md:flex" aria-label={steps.map((s) => `${s.label} ${s.used ? "used" : "not used"}`).join(", ")}>
      {steps.map((s) => (
        <span key={s.label} title={`${s.label}: ${s.used ? "used" : "not used"}`}
          className={`grid size-5 place-items-center rounded-md text-[0.66rem] font-semibold ${s.used ? "bg-ink text-paper" : "bg-paper-2 text-ink-3"}`}>
          {s.glyph}
        </span>
      ))}
    </span>
  );
}

function DeadlineRing({ uploadedAt, cutoffMin, now, summaryAt }: { uploadedAt: string; cutoffMin: number; now: number; summaryAt: string | null }) {
  const start = new Date(uploadedAt).getTime();
  const end = start + cutoffMin * 60000;
  const p = summaryAt ? 1 : Math.min(1, Math.max(0, (now - start) / (end - start)));
  const r = 26, c = 2 * Math.PI * r;
  const left = Math.max(0, Math.round((end - now) / 60000));
  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 64 64" className="size-16 -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--color-line)" strokeWidth="5" />
        <motion.circle cx="32" cy="32" r={r} fill="none" stroke={summaryAt ? "var(--color-leaf)" : "var(--color-ink)"} strokeWidth="5" strokeLinecap="round"
          strokeDasharray={c} animate={{ strokeDashoffset: c * (1 - p) }} transition={{ type: "spring", stiffness: 60, damping: 20 }} />
      </svg>
      <div>
        <p className="font-display text-[1.25rem] font-semibold leading-tight">{summaryAt ? "Summary sent" : `${left} min left`}</p>
        <p className="text-[0.88rem] text-ink-3">{summaryAt ? `at ${time(summaryAt)}` : `Open invites close at ${time(new Date(end))}`}</p>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); }}
      className="mt-5 rounded-full border border-paper/25 px-4 py-2 text-[0.9rem] transition-colors hover:border-paper/60">
      {done ? "Copied" : "Copy summary"}
    </button>
  );
}

function RunTimers({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="relative">
      <button disabled={busy} title="Sends queued emails that are due, runs reminders, no-response and the summary check now."
        onClick={async () => {
          setBusy(true);
          const r = await fetch("/api/simulate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tick: true }) });
          const j = await r.json().catch(() => ({}));
          setBusy(false);
          setNote(`${j.released ?? 0} sent, ${j.reminders ?? 0} reminders, ${(j.noResponse ?? 0) + (j.cutoff ?? 0)} closed`);
          setTimeout(() => setNote(null), 2400);
          onDone();
        }}
        className="whitespace-nowrap rounded-full border border-line bg-card px-4 py-2 text-[0.92rem] transition-colors hover:border-ink disabled:opacity-60">
        {busy ? "Running…" : "Run timers now"}
      </button>
      <AnimatePresence>
        {note && <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute right-0 top-full mt-2 whitespace-nowrap rounded-lg bg-ink px-3 py-1.5 text-[0.82rem] text-paper">{note}</motion.p>}
      </AnimatePresence>
    </div>
  );
}

// ---------------- Drawer ----------------

function InviteDrawer({ invite, data, onClose, onChanged }: { invite: InviteView | null; data: Detail; onClose: () => void; onChanged: () => void }) {
  const [tab, setTab] = useState<"thread" | "audit">("thread");
  const bodyRef = useRef<HTMLDivElement>(null);
  const activity = invite
    ? data.messages.filter((m) => m.invite_id === invite.invite_id).length + data.events.filter((e) => e.invite_id === invite.invite_id).length
    : 0;
  useEffect(() => {
    const el = bodyRef.current;
    if (el) requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight, behavior: "smooth" }));
  }, [activity, tab, invite?.invite_id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <AnimatePresence>
      {invite && (
        <>
          <motion.div key="scrim" className="fixed inset-0 z-50 bg-ink/25 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside key="sheet" role="dialog" aria-modal="true" aria-label={`${invite.invite_id}, ${invite.name}`}
            initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", stiffness: 340, damping: 36 }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[560px] flex-col bg-paper shadow-[-30px_0_80px_-40px_rgb(16_38_30/0.5)]">
            <div className="border-b border-line px-6 pb-5 pt-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[0.88rem] text-ink-3 tnum">{invite.invite_id}</p>
                  <h2 className="font-display mt-1 truncate text-[1.7rem] font-semibold leading-tight">{invite.name}</h2>
                  <p className="truncate text-[0.92rem] text-ink-2">{invite.email}</p>
                </div>
                <button onClick={onClose} aria-label="Close" className="grid size-9 shrink-0 place-items-center rounded-full bg-paper-2 text-ink-2 transition-colors hover:bg-line">
                  <svg viewBox="0 0 16 16" className="size-3.5"><path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                </button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.88rem] text-ink-2">
                <StatePill state={invite.state} />
                <span>Standard {rupees(invite.standard_fee)}</span>
                <span>Max {rupees(invite.max_fee)}</span>
                <span>Post by {formatDeadline(invite.post_deadline)}</span>
              </div>
              {invite.escalation_reason && invite.state === "ESCALATED" && (
                <p className="mt-3 rounded-lg bg-st-escalated-bg px-3 py-2 text-[0.88rem] text-st-escalated">Escalated: {invite.escalation_reason}</p>
              )}
              <div className="mt-4 rounded-xl border border-line bg-card px-4 py-3">
                <OverrideForm key={invite.invite_id} campaignId={data.campaign.id} inviteId={invite.invite_id} maxFee={invite.max_fee}
                  currentState={invite.state} locked={data.campaign.summary_sent || data.campaign.status !== "ACTIVE"} onChanged={onChanged} />
              </div>
              <div className="mt-5"><Segmented layoutKey="drawer" value={tab} onChange={setTab} options={[{ value: "thread", label: "Emails" }, { value: "audit", label: "Audit log" }]} /></div>
            </div>
            <div ref={bodyRef} className="flex-1 overflow-y-auto px-6 py-5" data-lenis-prevent>
              <AnimatePresence mode="wait" initial={false}>
                {tab === "thread"
                  ? <motion.div key="t" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} transition={{ duration: 0.18 }}><Thread invite={invite} data={data} onChanged={onChanged} /></motion.div>
                  : <motion.div key="a" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}><Audit invite={invite} data={data} /></motion.div>}
              </AnimatePresence>
            </div>
            {data.config.dryRun && data.campaign.status === "ACTIVE" && <Simulator invite={invite} campaignId={data.campaign.id} onSent={onChanged} />}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

const TYPE_LABEL: Record<string, string> = {
  offer: "Offer", agree_confirm: "Asked to confirm", counter: "Counter", confirmation: "Confirmation", clarification: "Clarification",
  reminder: "Reminder", answer: "Answer", decline_above_max: "Decline", close: "Close", holding: "Holding note", escalation: "Escalation to manager", reply: "Reply",
};

function Thread({ invite, data, onChanged }: { invite: InviteView; data: Detail; onChanged: () => void }) {
  const msgs = data.messages.filter((m) => m.invite_id === invite.invite_id);
  const queued = (data.outbox ?? []).filter((o) => o.invite_id === invite.invite_id && o.status === "PENDING");
  if (!msgs.length && !queued.length) return <p className="text-ink-3">No emails yet.</p>;
  return (
    <div className="flex flex-col gap-3">
      {queued.length > 0 && (
        <div className="order-last space-y-2">
          <AnimatePresence initial={false}>
            {queued.map((o) => <OutboxItem key={o.id} item={o} vetoMin={data.config.vetoMin} onChanged={onChanged} compact />)}
          </AnimatePresence>
        </div>
      )}
      {msgs.map((m) => {
        const mine = m.direction === "out";
        const manager = m.email_type === "escalation";
        return (
          <motion.div key={m.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={mine ? "flex" : "flex justify-end"}>
            <div className={`max-w-[90%] rounded-2xl px-4 py-3 text-[0.93rem] leading-relaxed ${manager ? "w-full rounded-xl border border-st-escalated/30 bg-st-escalated-bg/60" : mine ? "rounded-bl-md border border-line bg-card" : "rounded-br-md bg-paper-2"}`}>
              <p className="mb-1 flex flex-wrap gap-x-2 text-[0.76rem] text-ink-3">
                <span className={manager ? "font-medium text-st-escalated" : "font-medium text-ink-2"}>{mine ? TYPE_LABEL[m.email_type] ?? m.email_type : invite.name}</span>
                <span>{time(m.created_at)}</span>
                {manager && <span>to {m.to_addresses.join(", ")}</span>}
              </p>
              {manager && <p className="mb-1 font-medium">{m.subject}</p>}
              <p className="whitespace-pre-line">{mine ? emphasis(m.body.replace(/\n\nTeam Glowleaf$/, "")) : stripQuotedView(m.body)}</p>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

/** Plain-text emails mark the campaign name as *Name*; show it in italics here. */
function emphasis(text: string) {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) => (/^\*[^*]+\*$/.test(part) ? <em key={i}>{part.slice(1, -1)}</em> : part));
}

const stripQuotedView = (t: string) => t.split(/\n\s*On .{4,200}wrote:/)[0].split("\n").filter((l) => !l.trim().startsWith(">")).join("\n").trim();

const EVENT_LABEL: Record<string, string> = {
  inbound: "Reply received", classifier_output: "Classifier read the reply", decision: "Decision", email_out: "Email sent", email_out_dry_run: "Email recorded (dry run)",
  email_blocked: "Blocked by send check", email_failed: "Email failed", inbound_duplicate: "Duplicate ignored", inbound_superseded: "Older reply skipped",
  email_queued: "Email queued", email_cancelled: "Email cancelled", email_edited: "Email reworded", override: "Outcome overridden", state_restored: "Decision undone",
};

function Audit({ invite, data }: { invite: InviteView; data: Detail }) {
  const evs = data.events.filter((e) => e.invite_id === invite.invite_id);
  return (
    <ol className="relative ml-2 border-l border-line">
      {evs.map((e) => (
        <li key={e.id} className="relative pb-5 pl-5">
          <span className="absolute -left-[5px] top-1.5 size-2.5 rounded-full border-2 border-paper" style={{ background: e.kind === "decision" ? "var(--color-ink)" : e.kind === "email_blocked" ? "var(--color-st-declined)" : "var(--color-line)" }} />
          <p className="flex flex-wrap items-baseline gap-x-2 text-[0.9rem]">
            <span className="font-medium">{EVENT_LABEL[e.kind] ?? e.kind}</span>
            {e.kind === "decision" && <span className="rounded bg-ink px-1.5 py-0.5 text-[0.72rem] font-semibold text-paper tnum">{e.payload.rule}</span>}
            {e.actor === "manager" && <span className="rounded bg-st-escalated-bg px-1.5 py-0.5 text-[0.72rem] font-semibold text-st-escalated">Manager</span>}
            <span className="text-[0.78rem] text-ink-3">{time(e.created_at)}</span>
          </p>
          <p className="mt-0.5 text-[0.84rem] text-ink-2">{eventDetail(e)}</p>
        </li>
      ))}
    </ol>
  );
}

function eventDetail(e: EventView): string {
  const p = e.payload ?? {};
  switch (e.kind) {
    case "decision": return `${stateLabel(p.from)} to ${stateLabel(p.to)}${p.note ? `. ${p.note}` : ""}`;
    case "classifier_output":
      if (p.error) return `Failed: ${String(p.error).slice(0, 120)}`;
      return [`intent ${p.intent}`, p.fee_inr != null ? `fee ${p.fee_inr}` : null, p.commits ? "commits" : null, p.opt_out ? "opt-out" : null, p.auto_reply ? "auto-reply" : null,
        p.special_requests?.length ? `${p.special_requests.length} special request(s)` : null, `confidence ${p.confidence}`].filter(Boolean).join(", ");
    case "inbound": return `"${String(p.text ?? "").slice(0, 140)}" (matched by ${p.via})`;
    case "email_out": case "email_out_dry_run": return `${TYPE_LABEL[p.type] ?? p.type} to ${(p.to ?? []).join(", ")}`;
    case "email_blocked": return `${TYPE_LABEL[p.type] ?? p.type}: ${p.rule}`;
    case "email_queued": return `${TYPE_LABEL[p.type] ?? p.type} to ${(p.to ?? []).join(", ")}, sends at ${time(p.sendAfter)} unless you change it`;
    case "email_cancelled": return `${TYPE_LABEL[p.type] ?? p.type}: ${p.reason}`;
    case "email_edited": return `${TYPE_LABEL[p.type] ?? p.type} reworded before sending`;
    case "state_restored": return `${stateLabel(p.from)} back to ${stateLabel(p.to)}: ${p.reason}`;
    case "override": return `${stateLabel(p.from)} to ${stateLabel(p.to)}${p.fee ? ` at ${rupees(p.fee)}` : ""}. Reason: ${p.reason}`;
    default: return "";
  }
}

// ---------------- Simulator (DRY_RUN) ----------------

const base = { intent: "unclear", fee_inr: null, commits: false, special_requests: [], opt_out: false, auto_reply: false, answer: null, confidence: 0.95 };
function presets(inv: InviteView) {
  return [
    { label: "Accepts", text: "Yes, I'm in!", c: { ...base, intent: "accept" } },
    { label: "Asks ₹12,000", text: "Could you do ₹12,000 for this?", c: { ...base, intent: "fee_request", fee_inr: 12000 } },
    { label: "Commits at ₹8,000", text: "I'll do it for 8k.", c: { ...base, intent: "fee_request", fee_inr: 8000, commits: true } },
    { label: "Asks ₹18,000", text: "My rate is ₹18,000.", c: { ...base, intent: "fee_request", fee_inr: 18000 } },
    { label: "Wants exclusivity", text: "Happy to, if I'm your only skincare creator this month.", c: { ...base, intent: "accept", special_requests: [{ type: "exclusivity", text: "only skincare creator this month", covered_by_brief: false }] } },
    { label: "Vague", text: "Sounds good, let me check.", c: { ...base, intent: "unclear" } },
    { label: "Asks deadline", text: "When do I need to post by?", c: { ...base, intent: "question", answer: `Please post by ${formatDeadline(inv.post_deadline)}` } },
    { label: "Out of office", text: "I'm out of office until Monday. This is an automatic reply.", c: { ...base, auto_reply: true } },
    { label: "Opts out", text: "Please don't email me again.", c: { ...base, intent: "decline", opt_out: true } },
    { label: "Classifier fails", text: "Yes please, 12k works", fail: true },
  ] as { label: string; text: string; c?: object; fail?: boolean }[];
}

function Simulator({ invite, campaignId, onSent }: { invite: InviteView; campaignId: string; onSent: () => void }) {
  const [text, setText] = useState("");
  const [preset, setPreset] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const list = presets(invite);

  async function send() {
    if (!text.trim()) return;
    setBusy(true);
    setResult(null);
    const p = preset !== null ? list[preset] : null;
    const res = await fetch("/api/simulate", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ campaignId, inviteId: invite.invite_id, text, classification: p?.c, failClassifier: p?.fail }),
    });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    setResult(res.ok ? `Rule ${j.rule}${j.state ? `, now ${stateLabel(j.state).toLowerCase()}` : ""}` : j.error ?? "Failed");
    if (res.ok) { setText(""); setPreset(null); }
    onSent();
  }

  return (
    <div className="border-t border-line bg-card px-6 py-4">
      <p className="text-[0.84rem] text-ink-3">Reply as {invite.name.split(" ")[0]} (dry run)</p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {list.map((p, i) => (
          <button key={p.label} onClick={() => { setPreset(i); setText(p.text); }}
            className={`shrink-0 rounded-full border px-3 py-1 text-[0.8rem] transition-colors ${preset === i ? "border-ink bg-ink text-paper" : "border-line text-ink-2 hover:border-ink-3"}`}>
            {p.label}
          </button>
        ))}
      </div>
      <div className="mt-2.5 flex items-end gap-2">
        <textarea value={text} rows={2} onChange={(e) => { setText(e.target.value); setPreset(null); }}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(); }}
          placeholder="Type a reply. Free text is classified by Gemini." aria-label="Creator reply"
          className="min-h-[2.75rem] flex-1 resize-none rounded-xl border border-line bg-paper px-3.5 py-2.5 text-[0.93rem] outline-none focus:border-leaf" />
        <button onClick={send} disabled={busy || !text.trim()} className="h-11 rounded-xl bg-ink px-4 font-medium text-paper transition-colors hover:bg-leaf-2 disabled:opacity-50">
          {busy ? "Sending…" : "Send reply"}
        </button>
      </div>
      <p className="mt-2 min-h-[1.2rem] text-[0.8rem] text-ink-3">
        {result ?? (preset !== null ? "Preset: uses the classification Gemini should return." : "")}
      </p>
    </div>
  );
}
