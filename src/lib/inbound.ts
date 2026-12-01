// Inbound pipeline: dedupe → route → store → classify → decide → send gate (spec §3, §5).
import { q, tx, type Db } from "./db";
import { logEvent } from "./audit";
import { geminiClassifier, type Classifier } from "./classifier";
import { applyDecision, cancelPending, decide, loadInviteForUpdate, pendingOutbox } from "./engine";
import { env } from "./env";
import { isFinal, type Classification } from "./types";

export interface InboundEmail {
  providerId: string;
  messageIdHeader?: string | null;
  from: string;
  to: string[];
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
  receivedAt: Date;
}

export interface InboundResult {
  rule: string;
  campaignId?: string;
  inviteId?: string;
  state?: string;
}

const addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] ?? s).trim().toLowerCase();

/** Remove quoted history so the classifier only sees the creator's latest words. */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (const line of lines) {
    const l = line.trim();
    if (/^On .{4,200}wrote:\s*$/i.test(l)) break;
    if (/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}/i.test(l)) break;
    if (/^From:\s.+/i.test(l) && out.length > 0) break;
    if (/^_{5,}$/.test(l)) break;
    if (l.startsWith(">")) continue;
    out.push(line);
  }
  return out.join("\n").trim();
}

/** Route by Reply-To token → In-Reply-To/References → [INV-xxx] + sender among ACTIVE campaigns. */
export async function routeInbound(e: InboundEmail): Promise<{ campaignId: string; inviteId: string; via: string } | null> {
  // 1. The tag in the address we told them to reply to: reply+<token>@inbound-domain (Resend)
  //    or you+<token>@your-domain (Gmail). Tokens are 24 hex characters, so they can't be guessed.
  for (const t of e.to.map(addr)) {
    const m = t.match(/^[^@\s]*\+([a-f0-9]{24})@[^@\s]+$/i);
    if (m) {
      const [r] = await q<{ campaign_id: string; invite_id: string }>("select campaign_id, invite_id from invites where reply_token=$1", [m[1].toLowerCase()]);
      if (r) return { campaignId: r.campaign_id, inviteId: r.invite_id, via: "token" };
    }
  }
  // 2. Threading headers, matched only against emails we sent to creators (never the manager's escalations).
  const ids = [e.inReplyTo, ...(e.references ?? [])].filter(Boolean) as string[];
  if (ids.length) {
    const [r] = await q<{ campaign_id: string; invite_id: string }>(
      "select campaign_id, invite_id from messages where direction='out' and invite_id <> '' and email_type not in ('escalation','summary','upload_failed') and message_id_header = any($1::text[]) order by created_at desc limit 1",
      [ids],
    );
    if (r) return { campaignId: r.campaign_id, inviteId: r.invite_id, via: "headers" };
  }
  const inv = e.subject.match(/\[(INV-[A-Za-z0-9_-]+)\]/)?.[1];
  if (inv) {
    const [r] = await q<{ campaign_id: string; invite_id: string }>(
      `select i.campaign_id, i.invite_id from invites i
         join creators c on c.campaign_id=i.campaign_id and c.creator_id=i.creator_id
         join campaigns k on k.id=i.campaign_id
        where i.invite_id=$1 and lower(c.email)=$2 and k.status='ACTIVE'
        order by k.uploaded_at desc limit 1`,
      [inv, addr(e.from)],
    );
    if (r) return { campaignId: r.campaign_id, inviteId: r.invite_id, via: "subject" };
  }
  return null;
}

/**
 * Final and settled: a final state whose closing email has already gone out (or an escalation, which the
 * manager has already been told about). A final state whose closing email is still in the veto queue is
 * not settled yet: a newer reply can still replace that decision.
 */
async function isLockedFinal(db: Db, inv: { campaign_id: string; invite_id: string; state: string }) {
  if (!isFinal(inv.state)) return false;
  if (inv.state === "ESCALATED") return true;
  const pending = await pendingOutbox(db, inv.campaign_id, inv.invite_id);
  return pending.length === 0;
}

async function supersededBy(db: Db, campaignId: string, inviteId: string, receivedAt: Date, providerId: string) {
  const rows = await db.query(
    "select 1 from messages where campaign_id=$1 and invite_id=$2 and direction='in' and received_at > $3 and provider_message_id <> $4 limit 1",
    [campaignId, inviteId, receivedAt.toISOString(), providerId],
  );
  return rows.length > 0;
}

export async function handleInbound(
  e: InboundEmail,
  opts: { classifier?: Classifier; now?: Date; forcedClassification?: Classification | "FAIL" } = {},
): Promise<InboundResult> {
  const now = opts.now ?? new Date();
  const classifier = opts.classifier ?? geminiClassifier;

  // R1 — already processed (webhook retry).
  const dup = await q("select 1 from messages where provider_message_id=$1", [e.providerId]);
  if (dup.length) {
    await tx((db) => logEvent(db, null, null, "inbound_duplicate", { providerId: e.providerId }));
    return { rule: "R1" };
  }

  const route = await routeInbound(e);
  if (!route) {
    await tx((db) => logEvent(db, null, null, "inbound_unmatched", { from: e.from, to: e.to, subject: e.subject, providerId: e.providerId }));
    return { rule: "unmatched" };
  }
  const { campaignId, inviteId } = route;
  const latestText = stripQuoted(e.text);

  // Store the message under the invite lock.
  const stage1 = await tx(async (db) => {
    const loaded = await loadInviteForUpdate(db, campaignId, inviteId);
    if (!loaded) return { stop: "unmatched" as const };
    const again = await db.query("select 1 from messages where provider_message_id=$1", [e.providerId]);
    if (again.length) return { stop: "R1" as const };
    const [{ n }] = await db.query<{ n: string }>("select count(*)::text as n from messages where campaign_id=$1 and invite_id=$2 and direction='in'", [campaignId, inviteId]);
    await db.query(
      `insert into messages (campaign_id, invite_id, direction, email_type, round, provider_message_id, message_id_header, to_addresses, subject, body, received_at, created_at)
       values ($1,$2,'in','reply',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [campaignId, inviteId, Number(n) + 1, e.providerId, e.messageIdHeader ?? null, e.to, e.subject, e.text, e.receivedAt.toISOString(), now.toISOString()],
    );
    await logEvent(db, campaignId, inviteId, "inbound", { from: e.from, subject: e.subject, via: route.via, providerId: e.providerId, text: latestText });
    if (await isLockedFinal(db, loaded.inv)) {
      await db.query("update messages set handled=true where provider_message_id=$1", [e.providerId]);
      await logEvent(db, campaignId, inviteId, "decision", { rule: "R2", from: loaded.inv.state, to: loaded.inv.state, note: "reply after final state: logged only" });
      return { stop: "R2" as const, state: loaded.inv.state };
    }
    if (await supersededBy(db, campaignId, inviteId, e.receivedAt, e.providerId)) {
      await db.query("update messages set handled=true where provider_message_id=$1", [e.providerId]);
      await logEvent(db, campaignId, inviteId, "inbound_superseded", { providerId: e.providerId });
      return { stop: "superseded" as const };
    }
    return { stop: null, inv: loaded.inv };
  });
  if (stage1.stop) return { rule: stage1.stop, campaignId, inviteId, state: "state" in stage1 ? stage1.state : undefined };

  // Classify outside the lock (network call). The classifier never sees fees.
  let classification: Classification | null = null;
  let classifierError: string | null = null;
  try {
    if (opts.forcedClassification === "FAIL") throw new Error("simulated classifier failure");
    classification = opts.forcedClassification ?? (await classifier({
      campaign: stage1.inv!.campaign_name,
      deliverables: stage1.inv!.deliverables,
      postDeadline: String(stage1.inv!.post_deadline instanceof Date ? stage1.inv!.post_deadline.toISOString().slice(0, 10) : stage1.inv!.post_deadline).slice(0, 10),
      creatorText: latestText,
    }));
  } catch (err) {
    classifierError = String(err);
  }

  return tx(async (db) => {
    const loaded = await loadInviteForUpdate(db, campaignId, inviteId);
    if (!loaded) return { rule: "unmatched" };
    const { inv, cr } = loaded;
    await logEvent(db, campaignId, inviteId, "classifier_output", classification ?? { error: classifierError });
    const [msg] = await db.query<{ handled: boolean }>("select handled from messages where provider_message_id=$1", [e.providerId]);
    if (msg?.handled) return { rule: "R1", campaignId, inviteId, state: inv.state };
    await db.query("update messages set handled=true where provider_message_id=$1", [e.providerId]);
    if (await isLockedFinal(db, inv)) {
      await logEvent(db, campaignId, inviteId, "decision", { rule: "R2", from: inv.state, to: inv.state, note: "became final while classifying" });
      return { rule: "R2", campaignId, inviteId, state: inv.state };
    }
    if (await supersededBy(db, campaignId, inviteId, e.receivedAt, e.providerId)) {
      await logEvent(db, campaignId, inviteId, "inbound_superseded", { providerId: e.providerId });
      return { rule: "superseded", campaignId, inviteId, state: inv.state };
    }
    // Veto queue: a real reply (not an auto-reply) cancels anything still waiting to be sent and
    // undoes those decisions, so the agent acts on the creator's latest words only.
    if (!classification?.auto_reply) {
      await cancelPending(db, inv, "superseded by a newer reply", true, now);
    }
    const d = decide(inv, cr, classification, latestText, e.providerId);
    if (e.messageIdHeader && d.rule !== "R3") {
      await db.query("update invites set last_thread_message_id=$3 where campaign_id=$1 and invite_id=$2", [campaignId, inviteId, e.messageIdHeader]);
      inv.last_thread_message_id = e.messageIdHeader;
    }
    await applyDecision(db, inv, cr, d, now);
    return { rule: d.rule, campaignId, inviteId, state: inv.state };
  });
}
