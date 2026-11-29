// Manager actions from the dashboard (human in the loop). All are audited with actor = "manager".
// None of them can put a fee above max_fee in front of a creator or into a deal.
import { tx } from "./db";
import { logEvent } from "./audit";
import { gate, type OutboxRow } from "./mailer";
import { looseMoney } from "./money";
import { cancelPending, loadInviteForUpdate, setInvite, type Snapshot } from "./engine";
import { releaseOne } from "./tick";
import type { CampaignRow, FinalState } from "./types";

type Result = { ok: true; state?: string } | { ok: false; error: string };

async function lockItem(db: Parameters<Parameters<typeof tx>[0]>[0], id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [peek] = await db.query<OutboxRow>("select * from outbox where id=$1", [id]);
  if (!peek) return null;
  const loaded = await loadInviteForUpdate(db, peek.campaign_id, peek.invite_id);
  const [item] = await db.query<OutboxRow>("select * from outbox where id=$1 for update", [id]);
  if (!loaded || !item) return null;
  return { item, ...loaded };
}

/** Change the wording of a queued email. Every ₹ amount must still equal the approved figure. */
export async function editOutbox(id: string, body: string, now = new Date()): Promise<Result> {
  const text = body.replace(/\r\n/g, "\n").trim();
  if (!text) return { ok: false, error: "The email can't be empty" };
  if (text.length > 4000) return { ok: false, error: "The email is too long" };
  return tx(async (db) => {
    const l = await lockItem(db, id);
    if (!l) return { ok: false, error: "Email not found" };
    if (l.item.status !== "PENDING") return { ok: false, error: "This email has already left the queue" };
    // An edit may not bring in any figure that wasn't in the original email, ₹ sign or not.
    const allowed = new Set(looseMoney(l.item.body));
    const added = looseMoney(text).filter((n) => !allowed.has(n));
    if (added.length) {
      return { ok: false, error: `Edits can change wording only, not figures (${added.map((n) => n.toLocaleString("en-IN")).join(", ")} isn't in the original). Use an override to change the fee.` };
    }
    const g = await gate(db, {
      campaignId: l.item.campaign_id, inviteId: l.item.invite_id, type: l.item.email_type,
      to: l.item.to_addresses, subject: l.item.subject, body: text,
    }, l.item.id);
    if (g.block) {
      const why = g.block.startsWith("G8") || g.block.startsWith("G9")
        ? "Edits can change wording only. Every ₹ amount must stay at the approved figure; use an override to change the fee."
        : `The send check refused this edit (${g.block})`;
      return { ok: false, error: why };
    }
    await db.query("update outbox set body=$2, edited=true where id=$1", [id, text]);
    await logEvent(db, l.item.campaign_id, l.item.invite_id, "email_edited", { type: l.item.email_type, outboxId: id, before: l.item.body, after: text }, "manager");
    return { ok: true };
  });
}

/** Send a queued email now instead of waiting for the veto window. */
export async function sendNow(id: string, now = new Date()): Promise<Result> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Email not found" };
  return tx(async (db) => {
    const r = await releaseOne(db, id, now, "manager");
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  });
}

/**
 * Cancel a queued email. What happens to the invite:
 * - counter, clarification, agree_confirm: the decision is undone (state and step flags restored).
 * - reminder: state restored, but the one reminder counts as used, so it isn't queued again.
 * - answer, holding: no state change.
 * - offer, confirmation, decline, close: the invite becomes ESCALATED for the manager to decide (no email; she's the one deciding).
 */
export async function cancelOutbox(id: string, now = new Date()): Promise<Result> {
  return tx(async (db) => {
    const l = await lockItem(db, id);
    if (!l) return { ok: false, error: "Email not found" };
    if (l.item.status !== "PENDING") return { ok: false, error: "This email has already left the queue" };
    const { item, inv } = l;
    await db.query("update outbox set status='CANCELLED', status_note='cancelled by manager', released_at=$2 where id=$1", [id, now.toISOString()]);
    await logEvent(db, inv.campaign_id, inv.invite_id, "email_cancelled", { type: item.email_type, outboxId: id, reason: "cancelled by manager" }, "manager");

    const from = inv.state;
    const snap = (item.snapshot ?? null) as Snapshot | null;
    let note: string;
    if (["counter", "clarification", "agree_confirm", "reminder"].includes(item.email_type) && snap) {
      await setInvite(db, inv, { ...snap, ...(item.email_type === "reminder" ? { reminder_used: true } : {}) }, now);
      note = item.email_type === "reminder" ? "reminder cancelled; it counts as used" : `${item.email_type} cancelled; decision undone`;
    } else if (["offer", "confirmation", "decline_above_max", "close"].includes(item.email_type)) {
      await setInvite(db, inv, { state: "ESCALATED", final_fee: null, escalation_reason: `Manager cancelled the ${item.email_type.replace(/_/g, " ")} email` }, now);
      note = "closing email cancelled; manager to decide";
    } else {
      note = `${item.email_type} cancelled; no state change`;
    }
    await logEvent(db, inv.campaign_id, inv.invite_id, "decision", { rule: "M-cancel", from, to: inv.state, note }, "manager");
    return { ok: true, state: inv.state };
  });
}

const OVERRIDE_STATES: FinalState[] = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"];

/**
 * Set an invite's final outcome by hand. No email goes out; the manager tells the creator herself.
 * CONFIRMED needs a whole-rupee fee ≤ max_fee and a creator reply on record as evidence.
 */
export async function overrideOutcome(
  campaignId: string, inviteId: string, input: { state: string; fee?: number | null; reason: string }, now = new Date(),
): Promise<Result> {
  const state = input.state as FinalState;
  if (!OVERRIDE_STATES.includes(state)) return { ok: false, error: "Choose Confirmed, Declined, No response or Escalated" };
  const reason = (input.reason ?? "").trim();
  if (!reason) return { ok: false, error: "Add a short reason; it goes in the audit log" };
  return tx(async (db) => {
    const [campaign] = await db.query<CampaignRow>("select * from campaigns where id=$1 for update", [campaignId]);
    if (!campaign) return { ok: false, error: "Campaign not found" };
    if (campaign.status !== "ACTIVE" || campaign.summary_sent) return { ok: false, error: "The summary has already gone out, so outcomes can't change" };
    const loaded = await loadInviteForUpdate(db, campaignId, inviteId);
    if (!loaded) return { ok: false, error: "Invite not found" };
    const { inv, cr } = loaded;

    let fee: number | null = null;
    let evidence: string | null = inv.evidence_message_id;
    if (state === "CONFIRMED") {
      fee = Number(input.fee);
      if (!Number.isInteger(fee) || fee <= 0) return { ok: false, error: "Enter the agreed fee in whole rupees" };
      if (fee > cr.max_fee) return { ok: false, error: `That's above this creator's max of ₹${cr.max_fee.toLocaleString("en-IN")}. Deals can't go above max.` };
      const [reply] = await db.query<{ provider_message_id: string }>(
        "select provider_message_id from messages where campaign_id=$1 and invite_id=$2 and direction='in' order by received_at desc nulls last, created_at desc limit 1",
        [campaignId, inviteId]);
      if (!reply) return { ok: false, error: "There's no reply from this creator on record, so it can't be confirmed" };
      evidence = reply.provider_message_id;
    }

    await cancelPending(db, inv, "outcome overridden by manager", false, now, "manager");
    const from = inv.state;
    await setInvite(db, inv, {
      state, final_fee: fee, evidence_message_id: state === "CONFIRMED" ? evidence : inv.evidence_message_id,
      ...(state === "ESCALATED" ? { escalation_reason: `Manager: ${reason}` } : {}),
    }, now);
    await logEvent(db, campaignId, inviteId, "override", { from, to: state, fee, reason, evidence: state === "CONFIRMED" ? evidence : null }, "manager");
    await logEvent(db, campaignId, inviteId, "decision", { rule: "M-override", from, to: state, note: reason }, "manager");
    return { ok: true, state };
  });
}
