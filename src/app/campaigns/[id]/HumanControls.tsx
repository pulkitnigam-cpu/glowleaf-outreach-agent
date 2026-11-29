"use client";
// Human-in-the-loop controls: the veto queue (edit / cancel / send now) and outcome overrides.
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { Segmented } from "@/components/FeeBench";
import { rupees } from "@/lib/templates";

export interface OutboxView {
  id: string; invite_id: string; email_type: string; to_addresses: string[]; subject: string; body: string;
  status: "PENDING" | "SENT" | "CANCELLED" | "BLOCKED" | "FAILED"; status_note: string | null;
  send_after: string; edited: boolean; created_at: string; released_at: string | null;
}

const TYPE: Record<string, string> = {
  offer: "Offer", agree_confirm: "Asks to confirm", counter: "Counter", confirmation: "Confirmation", clarification: "Clarification",
  reminder: "Reminder", answer: "Answer", decline_above_max: "Decline", close: "Close", holding: "Holding note",
};
export const outboxTypeLabel = (t: string) => TYPE[t] ?? t;

/** What cancelling does to the invite, said before the manager confirms. */
const CANCEL_EFFECT: Record<string, string> = {
  offer: "The creator won't be contacted, and the invite moves to Escalated for you to decide.",
  confirmation: "The deal isn't sent, and the invite moves to Escalated for you to decide.",
  decline_above_max: "The decline isn't sent, and the invite moves to Escalated for you to decide.",
  close: "The close isn't sent, and the invite moves to Escalated for you to decide.",
  counter: "The counter is undone. The invite goes back to where it was before the creator's last reply.",
  clarification: "The clarification is undone, so it can still be used later.",
  agree_confirm: "The new fee is undone. The previous offer stands.",
  reminder: "No reminder goes out. It still counts as the one reminder for this creator.",
  answer: "The answer isn't sent. Nothing else changes.",
  holding: "The holding note isn't sent. The invite stays Escalated.",
};

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

async function act(body: Record<string, unknown>, url = "/api/outbox") {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  return r.ok && j.ok ? { ok: true as const, state: j.state as string | undefined } : { ok: false as const, error: (j.error as string) ?? "That didn't work" };
}

/** One queued email with its countdown and the three manager actions. */
export function OutboxItem({ item, vetoMin, creatorName, onChanged, compact = false }: {
  item: OutboxView; vetoMin: number; creatorName?: string; onChanged: () => void; compact?: boolean;
}) {
  const now = useNow(true);
  const [mode, setMode] = useState<"view" | "edit" | "cancel">("view");
  const [draft, setDraft] = useState(item.body.replace(/\n\nTeam Glowleaf$/, ""));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const left = Math.max(0, new Date(item.send_after).getTime() - now);
  const total = vetoMin * 60000;
  const mm = Math.floor(left / 60000);
  const ss = Math.floor((left % 60000) / 1000);
  const r = 15, c = 2 * Math.PI * r;

  async function run(kind: "edit" | "cancel" | "send") {
    setBusy(kind);
    setError(null);
    const body = kind === "edit" ? `${draft.trim()}\n\nTeam Glowleaf` : undefined;
    const res = await act({ id: item.id, action: kind, body });
    setBusy(null);
    if (!res.ok) { setError(res.error); return; }
    setMode("view");
    onChanged();
  }

  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24, transition: { duration: 0.2 } }}
      className={`rounded-2xl border border-dashed border-ink-3/50 bg-pollen-soft/40 ${compact ? "p-3.5" : "p-4"}`}>
      <div className="flex items-start gap-3">
        <div className="relative grid size-10 shrink-0 place-items-center" aria-label={`Sends in ${mm} minutes ${ss} seconds`}>
          <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90" aria-hidden>
            <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-line)" strokeWidth="3" />
            <circle cx="18" cy="18" r={r} fill="none" stroke="var(--color-ink)" strokeWidth="3" strokeLinecap="round"
              strokeDasharray={c} strokeDashoffset={c * (1 - left / total)} style={{ transition: "stroke-dashoffset 1s linear" }} />
          </svg>
          <span className="text-[0.68rem] font-semibold tnum">{mm}:{String(ss).padStart(2, "0")}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[0.84rem]">
            <span className="font-medium">{outboxTypeLabel(item.email_type)}</span>
            {creatorName && <span className="text-ink-2">to {creatorName}</span>}
            <span className="text-ink-3 tnum">{item.invite_id}</span>
            {item.edited && <span className="rounded bg-ink/10 px-1.5 text-[0.72rem] text-ink-2">Edited</span>}
          </p>
          {mode === "edit" ? (
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={4} aria-label="Email wording"
              className="mt-2 w-full resize-y rounded-xl border border-line bg-card px-3 py-2 text-[0.92rem] leading-relaxed outline-none focus:border-leaf" />
          ) : (
            <p className={`mt-1 whitespace-pre-line text-[0.92rem] leading-relaxed text-ink ${compact ? "" : "line-clamp-3"}`}>
              {item.body.replace(/\n\nTeam Glowleaf$/, "").split(/(\*[^*\n]+\*)/g).map((part, k) => (/^\*[^*]+\*$/.test(part) ? <em key={k}>{part.slice(1, -1)}</em> : part))}
            </p>
          )}
          <AnimatePresence>
            {mode === "cancel" && (
              <motion.p initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}
                className="mt-2 rounded-lg bg-st-declined-bg px-3 py-2 text-[0.86rem] text-st-declined">
                {CANCEL_EFFECT[item.email_type] ?? "This email won't be sent."}
              </motion.p>
            )}
          </AnimatePresence>
          {error && <p role="alert" className="mt-2 text-[0.86rem] text-st-declined">{error}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {mode === "view" && (
              <>
                <Btn onClick={() => run("send")} busy={busy === "send"} primary>Send now</Btn>
                <Btn onClick={() => { setDraft(item.body.replace(/\n\nTeam Glowleaf$/, "")); setMode("edit"); }}>Edit</Btn>
                <Btn onClick={() => setMode("cancel")}>Cancel email</Btn>
              </>
            )}
            {mode === "edit" && (
              <>
                <Btn onClick={() => run("edit")} busy={busy === "edit"} primary>Save wording</Btn>
                <Btn onClick={() => { setMode("view"); setError(null); }}>Discard changes</Btn>
              </>
            )}
            {mode === "cancel" && (
              <>
                <Btn onClick={() => run("cancel")} busy={busy === "cancel"} danger>Cancel this email</Btn>
                <Btn onClick={() => setMode("view")}>Keep it</Btn>
              </>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function Btn({ children, onClick, busy, primary, danger }: { children: React.ReactNode; onClick: () => void; busy?: boolean; primary?: boolean; danger?: boolean }) {
  return (
    <button onClick={onClick} disabled={busy}
      className={`rounded-full px-3.5 py-1.5 text-[0.84rem] font-medium transition-colors disabled:opacity-60 ${
        danger ? "bg-st-declined text-paper hover:opacity-90" : primary ? "bg-ink text-paper hover:bg-leaf-2" : "border border-line bg-card text-ink-2 hover:border-ink-3"}`}>
      {busy ? "Working…" : children}
    </button>
  );
}

/** Campaign-level list of everything waiting in the veto queue. */
export function OutboxPanel({ items, names, vetoMin, onChanged }: { items: OutboxView[]; names: Record<string, string>; vetoMin: number; onChanged: () => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, 4);
  return (
    <AnimatePresence initial={false}>
      {items.length > 0 && (
        <motion.section initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
          className="mt-6 rounded-[1.4rem] border border-line bg-card p-5 sm:p-6" aria-label="Emails waiting to be sent">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-[1.35rem] font-semibold">Waiting to send</h2>
            <p className="text-[0.9rem] text-ink-3">Creator emails wait {vetoMin} minutes so you can change or stop them.</p>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <AnimatePresence initial={false}>
              {shown.map((it) => <OutboxItem key={it.id} item={it} vetoMin={vetoMin} creatorName={names[it.invite_id]} onChanged={onChanged} />)}
            </AnimatePresence>
          </div>
          {items.length > 4 && (
            <button onClick={() => setAll((a) => !a)} className="mt-4 text-[0.9rem] font-medium text-leaf underline decoration-leaf/30 decoration-2 underline-offset-4 hover:decoration-leaf">
              {all ? "Show fewer" : `Show all ${items.length} waiting`}
            </button>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

type Target = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ESCALATED";
const LABEL: Record<Target, string> = { CONFIRMED: "Confirmed", DECLINED: "Declined", NO_RESPONSE: "No response", ESCALATED: "Escalated" };

/** Manual override of an invite's outcome. No email goes out. */
export function OverrideForm({ campaignId, inviteId, maxFee, currentState, locked, onChanged }: {
  campaignId: string; inviteId: string; maxFee: number; currentState: string; locked: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<Target>(currentState === "DECLINED" ? "CONFIRMED" : "DECLINED");
  const [fee, setFee] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const feeNum = Number(fee.replace(/[,₹\s]/g, ""));
  const overMax = state === "CONFIRMED" && fee !== "" && feeNum > maxFee;

  async function submit() {
    setBusy(true);
    setMsg(null);
    const res = await act({ campaignId, inviteId, state, fee: state === "CONFIRMED" ? feeNum : null, reason }, "/api/override");
    setBusy(false);
    if (!res.ok) { setMsg({ ok: false, text: res.error }); return; }
    setMsg({ ok: true, text: `Set to ${LABEL[state].toLowerCase()}. No email was sent.` });
    setReason("");
    onChanged();
  }

  if (locked) return <p className="text-[0.86rem] text-ink-3">The summary has gone out, so this outcome is final.</p>;
  return (
    <div>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center justify-between text-left text-[0.92rem] font-medium">
        Override the outcome
        <motion.svg animate={{ rotate: open ? 180 : 0 }} viewBox="0 0 16 16" className="size-4 text-ink-3" aria-hidden>
          <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </motion.svg>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="space-y-3 pt-3">
              <div className="max-w-full overflow-x-auto">
                <Segmented<Target> layoutKey={`ov-${inviteId}`} value={state} onChange={setState}
                  options={(Object.keys(LABEL) as Target[]).map((v) => ({ value: v, label: LABEL[v] }))} />
              </div>
              {state === "CONFIRMED" && (
                <label className="block text-[0.86rem] text-ink-2">
                  Agreed fee in rupees, up to {rupees(maxFee)}
                  <input inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} placeholder={String(maxFee)}
                    className={`mt-1 w-full rounded-xl border bg-card px-3 py-2 text-[0.95rem] tnum outline-none focus:border-leaf ${overMax ? "border-st-declined" : "border-line"}`} />
                  {overMax && <span className="mt-1 block text-st-declined">That's above max. Deals can't go above {rupees(maxFee)}.</span>}
                </label>
              )}
              <label className="block text-[0.86rem] text-ink-2">
                Reason, for the audit log
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Agreed exclusivity on a call"
                  className="mt-1 w-full rounded-xl border border-line bg-card px-3 py-2 text-[0.95rem] outline-none focus:border-leaf" />
              </label>
              <p className="text-[0.82rem] text-ink-3">No email goes to the creator. Anything still queued for this invite is cancelled.</p>
              <button onClick={submit} disabled={busy || !reason.trim() || overMax || (state === "CONFIRMED" && !feeNum)}
                className="rounded-full bg-ink px-4 py-2 text-[0.88rem] font-medium text-paper transition-colors hover:bg-leaf-2 disabled:opacity-50">
                {busy ? "Saving…" : `Set to ${LABEL[state].toLowerCase()}`}
              </button>
              {msg && <p role="status" className={`text-[0.86rem] ${msg.ok ? "text-leaf" : "text-st-declined"}`}>{msg.text}</p>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
