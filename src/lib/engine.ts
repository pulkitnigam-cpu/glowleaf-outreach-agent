// Decision engine (spec §5). Deterministic code makes every business decision.
// The classifier's output is treated as untrusted input and re-validated here.
import type { Db } from "./db";
import { logEvent } from "./audit";
import { sendEmail, type SendResult } from "./mailer";
import { creatorBody, creatorSubject, escalationBody, escalationSubject } from "./templates";
import type { CreatorEmailType, CreatorRow, InviteRow } from "./types";

export { decide, quoteForManager, CONFIDENCE_MIN, type Decision, type RuleId } from "./rules";
import type { Decision } from "./rules";

const creatorVars = (inv: InviteRow, cr: CreatorRow) => ({
  name: cr.name, campaign: inv.campaign_name, deliverables: inv.deliverables, deadline: inv.post_deadline,
  standard_fee: cr.standard_fee, max_fee: cr.max_fee, last_offer: inv.last_offer ?? cr.standard_fee,
});

export async function loadInviteForUpdate(db: Db, campaignId: string, inviteId: string) {
  const [inv] = await db.query<InviteRow>("select * from invites where campaign_id=$1 and invite_id=$2 for update", [campaignId, inviteId]);
  if (!inv) return null;
  const [cr] = await db.query<CreatorRow>("select * from creators where campaign_id=$1 and creator_id=$2", [campaignId, inv.creator_id]);
  return { inv, cr };
}

async function setInvite(db: Db, inv: InviteRow, fields: Record<string, unknown>, now: Date) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = $${i + 3}`).join(", ");
  await db.query(`update invites set ${sets}, updated_at = $${keys.length + 3} where campaign_id=$1 and invite_id=$2`,
    [inv.campaign_id, inv.invite_id, ...keys.map((k) => fields[k]), now.toISOString()]);
  Object.assign(inv, fields);
}

export async function sendCreatorEmail(db: Db, inv: InviteRow, cr: CreatorRow, type: CreatorEmailType, now: Date, extra: { fee?: number; answer?: string } = {}): Promise<SendResult> {
  return sendEmail(db, {
    campaignId: inv.campaign_id, inviteId: inv.invite_id, type, to: [cr.email],
    subject: creatorSubject(inv.invite_id, cr.name, inv.campaign_name),
    body: creatorBody(type, { ...creatorVars(inv, cr), ...extra }),
  }, now);
}

/** Move an invite to ESCALATED and tell its manager (plus an optional holding note to the creator). */
export async function escalate(db: Db, inv: InviteRow, cr: CreatorRow, reason: string, quoted: string | null, holding: boolean, now: Date) {
  await setInvite(db, inv, { state: "ESCALATED", escalation_reason: reason }, now);
  const body = escalationBody({ name: cr.name, email: cr.email, campaign: inv.campaign_name, lastOffer: inv.last_offer, quoted });
  const res = await sendEmail(db, {
    campaignId: inv.campaign_id, inviteId: inv.invite_id, type: "escalation", to: [inv.manager_email],
    subject: escalationSubject(inv.invite_id), body, quoted,
  }, now);
  if (holding) await sendCreatorEmail(db, inv, cr, "holding", now);
  return res;
}

/** Apply a decision inside the transaction holding the invite lock. */
export async function applyDecision(db: Db, inv: InviteRow, cr: CreatorRow, d: Decision, now: Date) {
  await logEvent(db, inv.campaign_id, inv.invite_id, "decision", { rule: d.rule, from: inv.state, to: d.state ?? inv.state, set: d.set ?? {}, note: d.note });

  if (d.optOut) {
    await db.query("insert into opt_outs (email, created_at) values ($1, $2) on conflict (email) do nothing", [cr.email.toLowerCase(), now.toISOString()]);
  }
  if (d.escalate) {
    await setInvite(db, inv, { ...(d.set ?? {}) }, now);
    await escalate(db, inv, cr, d.set?.escalation_reason ?? "Needs manager decision", d.escalate.quoted, d.escalate.holding, now);
    return;
  }

  // A deal requires a clear yes, a specific fee, fee ≤ max, and the inbound message as evidence.
  if (d.state === "CONFIRMED") {
    const fee = d.set?.final_fee;
    if (fee == null || fee > cr.max_fee || !d.set?.evidence_message_id) {
      await escalate(db, inv, cr, "Deal check failed", null, false, now);
      return;
    }
  }

  await setInvite(db, inv, { ...(d.set ?? {}), ...(d.state ? { state: d.state } : {}) }, now);
  if (d.creatorEmail) {
    const res = await sendCreatorEmail(db, inv, cr, d.creatorEmail.type, now, d.creatorEmail.vars);
    if (!res.ok) {
      // A system failure never counts against the creator: escalate that invite instead.
      await escalate(db, inv, cr, "failed" in res ? "Email could not be sent" : `Email blocked by send gate (${res.blocked})`, null, false, now);
    }
  }
}
