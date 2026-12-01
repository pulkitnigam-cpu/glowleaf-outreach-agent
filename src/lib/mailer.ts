// The single send gate (spec §7). Every outgoing email goes through sendEmail().
// The gate re-derives every check from the database — it does not trust its caller.
// Creator emails are not sent at once: they wait in the outbox (veto queue) for VETO_MIN minutes,
// and the gate runs again when they are released (releaseOutboxItem).
import { randomUUID } from "node:crypto";
import { Resend } from "resend";
import type { Db } from "./db";
import { env } from "./env";
import { logEvent, type Actor } from "./audit";
import { gmailReplyAddress, sendGmail } from "./gmail";
import { creatorSubject, escalationSubject, SUMMARY_SUBJECT, UPLOAD_FAILED_SUBJECT } from "./templates";
import { isFinal, type CampaignRow, type CreatorRow, type EmailType, type InviteRow } from "./types";

export const CREATOR_TYPES = new Set<EmailType>([
  "offer", "agree_confirm", "counter", "confirmation", "clarification",
  "reminder", "answer", "decline_above_max", "close", "holding",
]);
/** Emails that may only ever be sent once per invite. */
const ONCE_PER_INVITE = new Set<EmailType>([
  "offer", "counter", "clarification", "reminder", "confirmation", "decline_above_max", "close", "holding", "escalation",
]);
/** The single closing email(s) allowed by the transition into each final state. */
const CLOSING: Record<string, EmailType[]> = {
  CONFIRMED: ["confirmation"],
  DECLINED: ["decline_above_max", "close"],
  ESCALATED: ["escalation", "holding"],
  NO_RESPONSE: [],
};

export interface SendSpec {
  campaignId: string;
  inviteId: string | null;
  type: EmailType;
  to: string[];
  subject: string;
  body: string;
  /** Creator text quoted inside an escalation. Excluded from the ₹ check — it's their words, not our offer. */
  quoted?: string | null;
  /** Invite fields before the decision that produced this email (veto-queue undo). */
  snapshot?: Record<string, unknown> | null;
}

export type SendResult =
  | { ok: true; providerId: string; messageIdHeader: string }
  | { ok: true; queued: true; outboxId: string }
  | { ok: false; blocked: string }
  | { ok: false; failed: string };

export { moneyAmounts } from "./money";
import { moneyAmounts } from "./money";

const lower = (s: string) => s.trim().toLowerCase();

/**
 * The gate. `releasing` is the outbox row being released (it doesn't count against itself);
 * queued-but-unsent emails count towards the step limits and idempotency like sent ones.
 */
export async function gate(db: Db, s: SendSpec, releasing: string | null = null): Promise<{ block?: string; round: number; invite?: InviteRow; creator?: CreatorRow }> {
  const [campaign] = await db.query<CampaignRow>("select * from campaigns where id = $1", [s.campaignId]);
  if (!campaign) return { block: "G0 unknown campaign", round: 1 };
  const to = s.to.map(lower);
  if (to.length === 0) return { block: "G2 no recipient", round: 1 };

  // 3. Opt-outs — checked for every email type.
  const opted = await db.query("select email from opt_outs where email = any($1::text[])", [to]);
  if (opted.length) return { block: "G3 recipient opted out", round: 1 };

  // Campaign-level emails (no single invite).
  if (s.type === "summary" || s.type === "upload_failed") {
    const subject = s.type === "summary" ? SUMMARY_SUBJECT : UPLOAD_FAILED_SUBJECT;
    if (s.subject !== subject) return { block: "G1 subject not allowed", round: 1 };
    const managers = new Set(campaign.manager_emails.map(lower));
    if (!to.every((t) => managers.has(t))) return { block: "G2 recipient is not a manager on this file", round: 1 };
    if (s.type === "summary" && campaign.status !== "ACTIVE") return { block: "G4 campaign not ACTIVE", round: 1 };
    if (s.type === "upload_failed" && campaign.status !== "INVALID") return { block: "G4 upload_failed on a valid campaign", round: 1 };
    if (moneyAmounts(s.body).length) return { block: "G8 unexpected ₹ amount", round: 1 };
    const dup = await db.query("select 1 from messages where campaign_id=$1 and invite_id='' and email_type=$2 and direction='out'", [s.campaignId, s.type]);
    if (dup.length) return { block: "G7 already sent", round: 1 };
    return { round: 1 };
  }

  if (!s.inviteId) return { block: "G0 missing invite", round: 1 };
  const [invite] = await db.query<InviteRow>("select * from invites where campaign_id=$1 and invite_id=$2", [s.campaignId, s.inviteId]);
  if (!invite) return { block: "G0 unknown invite", round: 1 };
  const [creator] = await db.query<CreatorRow>("select * from creators where campaign_id=$1 and creator_id=$2", [s.campaignId, invite.creator_id]);
  if (!creator) return { block: "G0 unknown creator", round: 1 };

  // 1. Subject.
  const expectedSubject = CREATOR_TYPES.has(s.type)
    ? creatorSubject(invite.invite_id, creator.name, invite.campaign_name)
    : escalationSubject(invite.invite_id);
  if (s.subject !== expectedSubject || !/^(\[INV-[A-Za-z0-9_-]+\] |ESCALATION \[INV-[A-Za-z0-9_-]+\]$)/.test(s.subject)) {
    return { block: "G1 subject not allowed", round: 1 };
  }

  // 2. Recipient is that invite's creator or manager.
  const allowed = CREATOR_TYPES.has(s.type) ? lower(creator.email) : lower(invite.manager_email);
  if (to.length !== 1 || to[0] !== allowed) return { block: "G2 wrong recipient", round: 1 };

  // 4. Campaign ACTIVE.
  if (campaign.status !== "ACTIVE") return { block: "G4 campaign not ACTIVE", round: 1 };

  const prior = await db.query<{ email_type: string; n: string }>(
    "select email_type, count(*)::text as n from messages where campaign_id=$1 and invite_id=$2 and direction='out' group by email_type",
    [s.campaignId, s.inviteId],
  );
  const queued = await db.query<{ email_type: string; n: string }>(
    "select email_type, count(*)::text as n from outbox where campaign_id=$1 and invite_id=$2 and status='PENDING' and ($3::uuid is null or id <> $3::uuid) group by email_type",
    [s.campaignId, s.inviteId, releasing],
  );
  const sent = (t: string) => Number(prior.find((p) => p.email_type === t)?.n ?? 0) + Number(queued.find((p) => p.email_type === t)?.n ?? 0);

  // 5. Invite not final — except the single closing email of the transition into that state.
  if (isFinal(invite.state)) {
    const closers = CLOSING[invite.state] ?? [];
    if (!closers.includes(s.type)) return { block: "G5 invite is final", round: 1 };
    const creatorClosers = closers.filter((t) => CREATOR_TYPES.has(t));
    if (CREATOR_TYPES.has(s.type) && creatorClosers.some((t) => sent(t) > 0)) return { block: "G5 closing email already sent", round: 1 };
  } else if (["confirmation", "decline_above_max", "close", "holding", "escalation"].includes(s.type)) {
    return { block: "G5 closing email without a final state", round: 1 };
  }

  // 6 + 7. Step limits and idempotency.
  if (ONCE_PER_INVITE.has(s.type) && sent(s.type) > 0) {
    return { block: ["counter", "clarification", "reminder"].includes(s.type) ? "G6 step limit reached" : "G7 already sent", round: 1 };
  }
  const round = ONCE_PER_INVITE.has(s.type) ? 1 : Number(prior.find((p) => p.email_type === s.type)?.n ?? 0) + 1;

  // 8 + 9. Every ₹ amount equals the approved figure for this email; max fee only where it is that figure.
  let approved: number | null;
  switch (s.type) {
    case "offer": approved = creator.standard_fee; break;
    case "counter": case "decline_above_max": approved = creator.max_fee; break;
    case "confirmation":
      approved = invite.final_fee;
      if (approved == null) return { block: "G8 confirmation without final fee", round };
      if (!invite.evidence_message_id) return { block: "G8 confirmation without evidence message", round };
      break;
    case "close": case "holding": approved = null; break;
    default: approved = invite.last_offer;
  }
  if (approved != null && approved > creator.max_fee) return { block: "G8 approved figure above max", round };
  const body = s.quoted ? s.body.split(s.quoted).join("") : s.body;
  const amounts = moneyAmounts(body);
  if (amounts.some((a) => a !== approved)) return { block: "G8 ₹ amount does not match approved figure", round };
  if (!["counter", "decline_above_max"].includes(s.type) && amounts.includes(creator.max_fee) && approved !== creator.max_fee) {
    return { block: "G9 max fee disclosed", round };
  }
  return { round, invite, creator };
}

// ---------- transport ----------

let lastSendAt = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function transport(db: Db, msg: {
  to: string[]; subject: string; text: string; replyTo?: string; headers: Record<string, string>; threadId?: string | null;
}): Promise<{ id: string; messageIdHeader?: string | null; threadId?: string | null }> {
  if (env.dryRun) return { id: `dry_${randomUUID()}` };
  if (env.emailProvider === "gmail") {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(1000 * 2 ** attempt);
      try {
        const r = await sendGmail({
          to: msg.to, subject: msg.subject, text: msg.text, replyTo: msg.replyTo,
          inReplyTo: msg.headers["In-Reply-To"], references: msg.headers["References"], threadId: msg.threadId,
        }, db);
        return { id: `gmail:${r.id}`, messageIdHeader: r.messageIdHeader, threadId: r.threadId };
      } catch (e) {
        lastErr = e;
        if (/isn't connected|refresh failed/.test(String(e))) break; // retrying won't help
      }
    }
    throw new Error(`Gmail send failed: ${String(lastErr)}`);
  }
  const resend = new Resend(env.resendApiKey);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = Math.max(0, lastSendAt + 600 - Date.now()); // Resend default limit: 2 req/s
    if (wait) await sleep(wait);
    if (attempt) await sleep(1000 * 2 ** attempt);
    lastSendAt = Date.now();
    try {
      const { data, error } = await resend.emails.send({
        from: env.fromAddress, to: msg.to, subject: msg.subject, text: msg.text,
        replyTo: msg.replyTo, headers: msg.headers,
      });
      if (data?.id) return { id: data.id };
      lastErr = error;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Resend failed: ${JSON.stringify(lastErr)}`);
}

export const replyAddress = (token: string) => `reply+${token}@${env.inboundDomain}`;

/** Where a creator's reply should go: the Gmail account with a tag, or the Resend inbound address. */
async function replyAddressFor(token: string, db: Db) {
  return env.emailProvider === "gmail" && !env.dryRun ? gmailReplyAddress(token, db) : replyAddress(token);
}

/**
 * Send one email through the gate. Must be called inside the transaction that holds the invite lock.
 * Fully automatic by default (VETO_MIN=0): every email goes out at once. With VETO_MIN > 0, creator emails
 * wait in the outbox that long so a manager can edit or stop them; manager emails always go immediately.
 */
export async function sendEmail(db: Db, s: SendSpec, now: Date = new Date(), actor: Actor = "system"): Promise<SendResult> {
  const g = await gate(db, s);
  const where = { type: s.type, to: s.to, subject: s.subject };
  if (g.block) {
    await logEvent(db, s.campaignId, s.inviteId, "email_blocked", { ...where, rule: g.block, body: s.body }, actor);
    return { ok: false, blocked: g.block };
  }
  if (CREATOR_TYPES.has(s.type) && s.inviteId && env.vetoMin > 0) {
    const sendAfter = new Date(now.getTime() + env.vetoMin * 60000);
    const [row] = await db.query<{ id: string }>(
      `insert into outbox (campaign_id, invite_id, email_type, to_addresses, subject, body, send_after, snapshot, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [s.campaignId, s.inviteId, s.type, s.to, s.subject, s.body, sendAfter.toISOString(), s.snapshot ? JSON.stringify(s.snapshot) : null, now.toISOString()],
    );
    await logEvent(db, s.campaignId, s.inviteId, "email_queued", { ...where, outboxId: row.id, sendAfter: sendAfter.toISOString(), body: s.body }, actor);
    return { ok: true, queued: true, outboxId: row.id };
  }
  return deliver(db, s, g, now, actor);
}

export interface OutboxRow {
  id: string; campaign_id: string; invite_id: string; email_type: EmailType; to_addresses: string[]; subject: string; body: string;
  status: string; send_after: string | Date; snapshot: Record<string, unknown> | null; edited: boolean; created_at: string | Date;
}

/** Release one queued creator email: gate again (state may have changed), then send. Caller holds the invite lock. */
export async function releaseOutboxItem(db: Db, item: OutboxRow, now: Date, actor: Actor = "system"): Promise<SendResult> {
  const s: SendSpec = { campaignId: item.campaign_id, inviteId: item.invite_id, type: item.email_type, to: item.to_addresses, subject: item.subject, body: item.body };
  const g = await gate(db, s, item.id);
  if (g.block) {
    await db.query("update outbox set status='BLOCKED', status_note=$2, released_at=$3 where id=$1", [item.id, g.block, now.toISOString()]);
    await logEvent(db, s.campaignId, s.inviteId, "email_blocked", { type: s.type, to: s.to, subject: s.subject, rule: g.block, body: s.body, outboxId: item.id }, actor);
    return { ok: false, blocked: g.block };
  }
  const res = await deliver(db, s, g, now, actor);
  await db.query("update outbox set status=$2, status_note=$3, released_at=$4 where id=$1",
    [item.id, res.ok ? "SENT" : "FAILED", res.ok ? null : "failed" in res ? res.failed.slice(0, 300) : null, now.toISOString()]);
  return res;
}

async function deliver(db: Db, s: SendSpec, g: Awaited<ReturnType<typeof gate>>, now: Date, actor: Actor): Promise<SendResult> {
  const where = { type: s.type, to: s.to, subject: s.subject };
  const domain = (env.fromAddress.match(/@([^>\s]+)/)?.[1] ?? env.inboundDomain).trim();
  const messageIdHeader = `<${randomUUID()}@${domain}>`;
  const headers: Record<string, string> = { "Message-ID": messageIdHeader };
  let replyTo: string | undefined;
  let threadId: string | null = null;
  const creatorMail = Boolean(g.invite && CREATOR_TYPES.has(s.type));
  let providerId: string;
  let sentMessageId = messageIdHeader;
  try {
    if (creatorMail && g.invite) {
      replyTo = await replyAddressFor(g.invite.reply_token, db);
      threadId = (g.invite as { provider_thread_id?: string | null }).provider_thread_id ?? null;
      if (g.invite.last_thread_message_id) {
        headers["In-Reply-To"] = g.invite.last_thread_message_id;
        headers["References"] = g.invite.last_thread_message_id;
      }
    }
    const r = await transport(db, { to: s.to, subject: s.subject, text: s.body, replyTo, headers, threadId });
    providerId = r.id;
    if (r.messageIdHeader) sentMessageId = r.messageIdHeader;
    if (r.threadId) threadId = r.threadId;
  } catch (e) {
    await logEvent(db, s.campaignId, s.inviteId, "email_failed", { ...where, error: String(e) }, actor);
    return { ok: false, failed: String(e) };
  }

  await db.query(
    `insert into messages (campaign_id, invite_id, direction, email_type, round, provider_message_id, message_id_header, to_addresses, subject, body, created_at)
     values ($1, $2, 'out', $3, $4, $5, $6, $7, $8, $9, $10)`,
    [s.campaignId, s.inviteId ?? "", s.type, g.round, providerId, sentMessageId, s.to, s.subject, s.body, now.toISOString()],
  );
  if (creatorMail) {
    await db.query(
      "update invites set last_outbound_at=$3, last_thread_message_id=$4, provider_thread_id=coalesce($5, provider_thread_id), updated_at=$3 where campaign_id=$1 and invite_id=$2",
      [s.campaignId, s.inviteId, now.toISOString(), sentMessageId, threadId],
    );
  }
  await logEvent(db, s.campaignId, s.inviteId, env.dryRun ? "email_out_dry_run" : "email_out", { ...where, round: g.round, providerId, body: s.body }, actor);
  return { ok: true, providerId, messageIdHeader: sentMessageId };
}
