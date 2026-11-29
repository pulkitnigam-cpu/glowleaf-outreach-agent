// Upload → validate → (invalid) error email, STOP | (valid) save → offers (spec §3, §5 "On upload").
import { randomBytes } from "node:crypto";
import { q, tx } from "./db";
import { logEvent } from "./audit";
import { validateWorkbook } from "./excel";
import { sendEmail } from "./mailer";
import { escalate, loadInviteForUpdate, sendCreatorEmail } from "./engine";
import { UPLOAD_FAILED_SUBJECT, uploadFailedBody } from "./templates";

export interface UploadResult {
  ok: boolean;
  campaignId: string | null;
  errors: string[];
  errorEmailSentTo: string[];
  offersSent: number;
}

export async function processUpload(fileName: string, bytes: Uint8Array, now = new Date()): Promise<UploadResult> {
  const v = validateWorkbook(fileName, bytes, now);

  if (!v.ok) {
    const campaignId = await tx(async (db) => {
      const [c] = await db.query<{ id: string }>(
        "insert into campaigns (file_name, uploaded_at, status, manager_emails) values ($1,$2,'INVALID',$3) returning id",
        [fileName, now.toISOString(), v.managerEmails],
      );
      await logEvent(db, c.id, null, "upload_invalid", { fileName, errors: v.errors });
      if (v.managerEmails.length) {
        await sendEmail(db, {
          campaignId: c.id, inviteId: null, type: "upload_failed", to: v.managerEmails,
          subject: UPLOAD_FAILED_SUBJECT, body: uploadFailedBody(v.errors),
        }, now);
      }
      return c.id;
    });
    return { ok: false, campaignId, errors: v.errors, errorEmailSentTo: v.managerEmails, offersSent: 0 };
  }

  const campaignId = await tx(async (db) => {
    const [c] = await db.query<{ id: string }>(
      "insert into campaigns (file_name, uploaded_at, status, manager_emails) values ($1,$2,'ACTIVE',$3) returning id",
      [fileName, now.toISOString(), v.managerEmails],
    );
    for (const cr of v.creators) {
      await db.query(
        "insert into creators (campaign_id, creator_id, name, email, niche, standard_fee, max_fee) values ($1,$2,$3,$4,$5,$6,$7)",
        [c.id, cr.creator_id, cr.name, cr.email, cr.niche, cr.standard_fee, cr.max_fee],
      );
    }
    for (const iv of v.invites) {
      const std = v.creators.find((x) => x.creator_id === iv.creator_id)!.standard_fee;
      await db.query(
        `insert into invites (campaign_id, invite_id, creator_id, campaign_name, deliverables, post_deadline, manager_email, reply_token, state, last_offer, row_order, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,'OFFERED',$9,$10,$11)`,
        [c.id, iv.invite_id, iv.creator_id, iv.campaign, iv.deliverables, iv.post_deadline, iv.manager_email,
         randomBytes(12).toString("hex"), std, iv.row_order, now.toISOString()],
      );
    }
    await logEvent(db, c.id, null, "upload_valid", { fileName, creators: v.creators.length, invites: v.invites.length });
    return c.id;
  });

  let offersSent = 0;
  for (const iv of v.invites) {
    await tx(async (db) => {
      const loaded = await loadInviteForUpdate(db, campaignId, iv.invite_id);
      if (!loaded) return;
      const { inv, cr } = loaded;
      const opted = await db.query("select 1 from opt_outs where email=$1", [cr.email.toLowerCase()]);
      if (opted.length) {
        // Opted out in an earlier campaign: never email again; accounted for as DECLINED.
        await db.query("update invites set state='DECLINED', updated_at=$3 where campaign_id=$1 and invite_id=$2",
          [campaignId, inv.invite_id, now.toISOString()]);
        await logEvent(db, campaignId, inv.invite_id, "decision", { rule: "R4", from: "OFFERED", to: "DECLINED", note: "creator opted out earlier; no offer sent" });
        return;
      }
      const res = await sendCreatorEmail(db, inv, cr, "offer", now);
      if (res.ok) offersSent++;
      else await escalate(db, inv, cr, "Offer email could not be sent", null, false, now);
    });
  }
  return { ok: true, campaignId, errors: [], errorEmailSentTo: [], offersSent };
}

export async function listCampaigns() {
  return q(`select c.id, c.file_name, c.uploaded_at, c.status, c.summary_sent, c.manager_emails,
       (select array_agg(distinct campaign_name) from invites i where i.campaign_id=c.id) as names,
       (select count(*)::int from invites i where i.campaign_id=c.id) as total,
       (select count(*)::int from invites i where i.campaign_id=c.id and state in ('CONFIRMED','DECLINED','ESCALATED','NO_RESPONSE')) as done,
       (select count(*)::int from invites i where i.campaign_id=c.id and state='CONFIRMED') as confirmed,
       (select coalesce(sum(final_fee),0)::int from invites i where i.campaign_id=c.id and state='CONFIRMED') as spend
     from campaigns c order by c.uploaded_at desc limit 50`);
}

export async function getCampaignDetail(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [campaign] = await q("select * from campaigns where id=$1", [id]);
  if (!campaign) return null;
  const invites = await q(
    `select i.invite_id, i.creator_id, i.campaign_name, i.deliverables, i.post_deadline, i.manager_email, i.state, i.last_offer, i.final_fee,
            i.counter_used, i.clarify_used, i.reminder_used, i.last_outbound_at, i.escalation_reason, i.row_order, i.updated_at,
            c.name, c.email, c.niche, c.standard_fee, c.max_fee
       from invites i join creators c on c.campaign_id=i.campaign_id and c.creator_id=i.creator_id
      where i.campaign_id=$1 order by i.row_order`, [id]);
  const messages = await q(
    "select id, invite_id, direction, email_type, round, subject, body, to_addresses, created_at from messages where campaign_id=$1 order by created_at, id", [id]);
  const events = await q("select id, invite_id, kind, payload, actor, created_at from events where campaign_id=$1 order by created_at, id", [id]);
  const outbox = await q(
    "select id, invite_id, email_type, to_addresses, subject, body, status, status_note, send_after, edited, created_at, released_at from outbox where campaign_id=$1 order by send_after, created_at", [id]);
  return { campaign, invites, messages, events, outbox };
}
