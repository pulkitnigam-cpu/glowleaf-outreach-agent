// Decision engine (spec §5). Deterministic code makes every business decision.
// The classifier's output is treated as untrusted input and re-validated here.
import type { Db } from "./db";
import { logEvent, type Actor } from "./audit";
import { sendEmail, type OutboxRow, type SendResult } from "./mailer";
import { creatorBody, creatorSubject, escalationBody, escalationSubject } from "./templates";
import type { CreatorEmailType, CreatorRow, InviteRow } from "./types";

export { decide, quoteForManager, CONFIDENCE_MIN, CONFIRM_MIN, type Decision, type RuleId } from "./rules";
import type { Decision } from "./rules";

const creatorVars = (inv: InviteRow, cr: CreatorRow) => ({
  name: cr.name, campaign: inv.campaign_name, deliverables: inv.deliverables, deadline: inv.post_deadline,
  standard_fee: cr.standard_fee, max_fee: cr.max_fee, last_offer: inv.last_offer ?? cr.standard_fee,
});

/** The invite fields a decision can change. Saved with each queued email so cancelling it can undo the decision. */
const SNAPSHOT_FIELDS = ["state", "last_offer", "final_fee", "counter_used", "clarify_used", "reminder_used", "escalation_reason", "evidence_message_id"] as const;
export type Snapshot = Partial<Pick<InviteRow, (typeof SNAPSHOT_FIELDS)[number]>>;
export const snapshotOf = (inv: InviteRow): Snapshot => Object.fromEntries(SNAPSHOT_FIELDS.map((k) => [k, inv[k]])) as Snapshot;

export async function loadInviteForUpdate(db: Db, campaignId: string, inviteId: string) {
  const [inv] = await db.query<InviteRow>("select * from invites where campaign_id=$1 and invite_id=$2 for update", [campaignId, inviteId]);
  if (!inv) return null;
  const [cr] = await db.query<CreatorRow>("select * from creators where campaign_id=$1 and creator_id=$2", [campaignId, inv.creator_id]);
  return { inv, cr };
}

export async function setInvite(db: Db, inv: InviteRow, fields: Record<string, unknown>, now: Date) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(", ");
  await db.query(`update invites set ${sets}, updated_at = $${keys.length + 3} where campaign_id=$1 and invite_id=$2`,
    [inv.campaign_id, inv.invite_id, ...keys.map((k) => fields[k]), now.toISOString()]);
  Object.assign(inv, fields);
}

export async function sendCreatorEmail(
  db: Db, inv: InviteRow, cr: CreatorRow, type: CreatorEmailType, now: Date,
  extra: { fee?: number; answer?: string } = {}, snapshot: Snapshot | null = null, actor: Actor = "system",
): Promise<SendResult> {
  return sendEmail(db, {
    campaignId: inv.campaign_id, inviteId: inv.invite_id, type, to: [cr.email],
    subject: creatorSubject(inv.invite_id, cr.name, inv.campaign_name),
    body: creatorBody(type, { ...creatorVars(inv, cr), ...extra }),
    snapshot,
  }, now, actor);
}

/** Move an invite to ESCALATED and tell its manager (plus an optional holding note to the creator). */
export async function escalate(
  db: Db, inv: InviteRow, cr: CreatorRow, reason: string, quoted: string | null, holding: boolean, now: Date,
  snapshot: Snapshot | null = null, actor: Actor = "system",
) {
  const snap = snapshot ?? snapshotOf(inv);
  await setInvite(db, inv, { state: "ESCALATED", escalation_reason: reason }, now);
  const body = escalationBody({ name: cr.name, email: cr.email, campaign: inv.campaign_name, lastOffer: inv.last_offer, quoted });
  const res = await sendEmail(db, {
    campaignId: inv.campaign_id, inviteId: inv.invite_id, type: "escalation", to: [inv.manager_email],
    subject: escalationSubject(inv.invite_id), body, quoted,
  }, now, actor);
  if (holding) await sendCreatorEmail(db, inv, cr, "holding", now, {}, snap, actor);
  return res;
}

/** Apply a decision inside the transaction holding the invite lock. */
export async function applyDecision(db: Db, inv: InviteRow, cr: CreatorRow, d: Decision, now: Date) {
  const snap = snapshotOf(inv);
  await logEvent(db, inv.campaign_id, inv.invite_id, "decision", { rule: d.rule, from: inv.state, to: d.state ?? inv.state, set: d.set ?? {}, note: d.note });

  if (d.optOut) {
    await db.query("insert into opt_outs (email, created_at) values ($1, $2) on conflict (email) do nothing", [cr.email.toLowerCase(), now.toISOString()]);
    await cancelPending(db, inv, "creator opted out", false, now);
  }
  if (d.escalate) {
    await setInvite(db, inv, { ...(d.set ?? {}) }, now);
    await escalate(db, inv, cr, d.set?.escalation_reason ?? "Needs manager decision", d.escalate.quoted, d.escalate.holding, now, snap);
    return;
  }

  // A deal requires a clear yes, a specific fee, fee ≤ max, and the inbound message as evidence.
  if (d.state === "CONFIRMED") {
    const fee = d.set?.final_fee;
    if (fee == null || fee > cr.max_fee || !d.set?.evidence_message_id) {
      await escalate(db, inv, cr, "Deal check failed", null, false, now, snap);
      return;
    }
  }

  await setInvite(db, inv, { ...(d.set ?? {}), ...(d.state ? { state: d.state } : {}) }, now);
  if (d.creatorEmail) {
    const res = await sendCreatorEmail(db, inv, cr, d.creatorEmail.type, now, d.creatorEmail.vars, snap);
    if (!res.ok) {
      // A system failure never counts against the creator: escalate that invite instead.
      await escalate(db, inv, cr, "failed" in res ? "Email could not be sent" : `Email blocked by send gate (${res.blocked})`, null, false, now, snap);
    }
  }
}

// ---------- veto queue ----------

export async function pendingOutbox(db: Db, campaignId: string, inviteId: string): Promise<OutboxRow[]> {
  return db.query<OutboxRow>(
    "select * from outbox where campaign_id=$1 and invite_id=$2 and status='PENDING' order by created_at, id",
    [campaignId, inviteId],
  );
}

/**
 * Cancel every queued email for an invite. With `restore`, the invite goes back to the state it had
 * before the earliest cancelled decision (used when a newer reply supersedes unsent emails).
 */
export async function cancelPending(db: Db, inv: InviteRow, reason: string, restore: boolean, now: Date, actor: Actor = "system") {
  const items = await pendingOutbox(db, inv.campaign_id, inv.invite_id);
  for (const it of items) {
    await db.query("update outbox set status='CANCELLED', status_note=$2, released_at=$3 where id=$1", [it.id, reason, now.toISOString()]);
    await logEvent(db, inv.campaign_id, inv.invite_id, "email_cancelled", { type: it.email_type, outboxId: it.id, reason }, actor);
  }
  const snap = items.find((i) => i.snapshot)?.snapshot as Snapshot | undefined;
  if (restore && snap) {
    const from = inv.state;
    await setInvite(db, inv, { ...snap }, now);
    await logEvent(db, inv.campaign_id, inv.invite_id, "state_restored", { from, to: inv.state, reason }, actor);
  }
  return items.length;
}
