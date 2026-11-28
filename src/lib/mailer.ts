// The single send gate (spec §7). Every outgoing email goes through sendEmail().
// The gate re-derives every check from the database — it does not trust its caller.
import { randomUUID } from "node:crypto";
import { Resend } from "resend";
import type { Db } from "./db";
import { env } from "./env";
import { logEvent } from "./audit";
import { creatorSubject, escalationSubject, SUMMARY_SUBJECT, UPLOAD_FAILED_SUBJECT } from "./templates";
import { isFinal, type CampaignRow, type CreatorRow, type EmailType, type InviteRow } from "./types";

const CREATOR_TYPES = new Set<EmailType>([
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
}

export type SendResult =
  | { ok: true; providerId: string; messageIdHeader: string }
  | { ok: false; blocked: string }
  | { ok: false; failed: string };

export { moneyAmounts } from "./money";
import { moneyAmounts } from "./money";

const lower = (s: string) => s.trim().toLowerCase();

async function gate(db: Db, s: SendSpec): Promise<{ block?: string; round: number; invite?: InviteRow; creator?: CreatorRow }> {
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
  const sent = (t: string) => Number(prior.find((p) => p.email_type === t)?.n ?? 0);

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
  const round = ONCE_PER_INVITE.has(s.type) ? 1 : sent(s.type) + 1;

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

async function transport(msg: {
  to: string[]; subject: string; text: string; replyTo?: string; headers: Record<string, string>;
}): Promise<string> {
  if (env.dryRun) return `dry_${randomUUID()}`;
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
      if (data?.id) return data.id;
      lastErr = error;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Resend failed: ${JSON.stringify(lastErr)}`);
}

export const replyAddress = (token: string) => `reply+${token}@${env.inboundDomain}`;

/** Send one email through the gate. Must be called inside the transaction that holds the invite lock. */
export async function sendEmail(db: Db, s: SendSpec, now: Date = new Date()): Promise<SendResult> {
  const g = await gate(db, s);
  const where = { type: s.type, to: s.to, subject: s.subject };
  if (g.block) {
    await logEvent(db, s.campaignId, s.inviteId, "email_blocked", { ...where, rule: g.block, body: s.body });
    return { ok: false, blocked: g.block };
  }

  const domain = (env.fromAddress.match(/@([^>\s]+)/)?.[1] ?? env.inboundDomain).trim();
  const messageIdHeader = `<${randomUUID()}@${domain}>`;
  const headers: Record<string, string> = { "Message-ID": messageIdHeader };
  let replyTo: string | undefined;
  if (g.invite && CREATOR_TYPES.has(s.type)) {
    replyTo = replyAddress(g.invite.reply_token);
    if (g.invite.last_thread_message_id) {
      headers["In-Reply-To"] = g.invite.last_thread_message_id;
      headers["References"] = g.invite.last_thread_message_id;
    }
  }

  let providerId: string;
  try {
    providerId = await transport({ to: s.to, subject: s.subject, text: s.body, replyTo, headers });
  } catch (e) {
    await logEvent(db, s.campaignId, s.inviteId, "email_failed", { ...where, error: String(e) });
    return { ok: false, failed: String(e) };
  }

  await db.query(
    `insert into messages (campaign_id, invite_id, direction, email_type, round, provider_message_id, message_id_header, to_addresses, subject, body, created_at)
     values ($1, $2, 'out', $3, $4, $5, $6, $7, $8, $9, $10)`,
    [s.campaignId, s.inviteId ?? "", s.type, g.round, providerId, messageIdHeader, s.to, s.subject, s.body, now.toISOString()],
  );
  if (g.invite && CREATOR_TYPES.has(s.type)) {
    await db.query(
      "update invites set last_outbound_at=$3, last_thread_message_id=$4, updated_at=$3 where campaign_id=$1 and invite_id=$2",
      [s.campaignId, s.inviteId, now.toISOString(), messageIdHeader],
    );
  }
  await logEvent(db, s.campaignId, s.inviteId, env.dryRun ? "email_out_dry_run" : "email_out", { ...where, round: g.round, providerId, body: s.body });
  return { ok: true, providerId, messageIdHeader };
}
