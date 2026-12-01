// Timers (spec §5 "On timer"): release the veto queue, reminders, NO_RESPONSE, hard cutoff, summary.
import { q, tx, type Db } from "./db";
import { env } from "./env";
import { logEvent } from "./audit";
import { releaseOutboxItem, sendEmail, type OutboxRow } from "./mailer";
import { cancelPending, escalate, loadInviteForUpdate, pendingOutbox, sendCreatorEmail, snapshotOf } from "./engine";
import { SUMMARY_SUBJECT, summaryLine } from "./templates";
import { pollGmail } from "./gmail";
import { handleInbound } from "./inbound";
import { OPEN_STATES, isFinal, type CampaignRow } from "./types";

const minutesSince = (t: string | Date | null, now: Date) => (t ? (now.getTime() - new Date(t).getTime()) / 60000 : 0);

export interface TickReport { inbound: number; released: number; reminders: number; noResponse: number; cutoff: number; summaries: number; inboundError?: string }

/** Release one queued email now (its veto window ended, or the manager pressed "Send now"). */
export async function releaseOne(db: Db, outboxId: string, now: Date, actor: "system" | "manager" = "system") {
  const [peek] = await db.query<OutboxRow>("select * from outbox where id=$1", [outboxId]);
  if (!peek) return { ok: false as const, error: "Email not found" };
  const loaded = await loadInviteForUpdate(db, peek.campaign_id, peek.invite_id);
  const [item] = await db.query<OutboxRow>("select * from outbox where id=$1 for update", [outboxId]);
  if (!loaded || !item || item.status !== "PENDING") return { ok: false as const, error: "This email is no longer waiting to be sent" };
  const res = await releaseOutboxItem(db, item, now, actor);
  if (!res.ok && "failed" in res) {
    // A system failure never counts against the creator: escalate that invite.
    await escalate(db, loaded.inv, loaded.cr, "Email could not be sent", null, false, now, snapshotOf(loaded.inv));
  }
  return res.ok ? { ok: true as const } : { ok: false as const, error: "blocked" in res ? `Blocked by the send check: ${res.blocked}` : "Sending failed" };
}

export async function runTick(now = new Date()): Promise<TickReport> {
  const report: TickReport = { inbound: 0, released: 0, reminders: 0, noResponse: 0, cutoff: 0, summaries: 0 };

  // 0. Gmail: read new creator replies (there is no webhook for Gmail, so the timer polls the inbox).
  if (env.emailProvider === "gmail" && !env.dryRun) {
    try {
      report.inbound = await pollGmail((e) => handleInbound(e));
    } catch (e) {
      report.inboundError = String(e).slice(0, 200); // e.g. not connected yet; timers still run
    }
  }

  // 1. Veto queue: send every creator email whose window has ended.
  const due = await q<{ id: string }>(
    "select o.id from outbox o join campaigns c on c.id=o.campaign_id where o.status='PENDING' and o.send_after <= $1 and c.status='ACTIVE' order by o.send_after, o.created_at",
    [now.toISOString()],
  );
  for (const { id } of due) {
    const r = await tx((db) => releaseOne(db, id, now));
    if (r.ok) report.released++;
  }

  const campaigns = await q<CampaignRow>("select * from campaigns where status='ACTIVE' order by uploaded_at");
  for (const c of campaigns) {
    const open = await q<{ invite_id: string }>(
      "select invite_id from invites where campaign_id=$1 and state = any($2::text[]) order by row_order", [c.id, [...OPEN_STATES]]);

    for (const { invite_id } of open) {
      await tx(async (db) => {
        const loaded = await loadInviteForUpdate(db, c.id, invite_id);
        if (!loaded || isFinal(loaded.inv.state)) return;
        const { inv, cr } = loaded;
        const toNoResponse = async (rule: string, note: string) => {
          await db.query("update invites set state='NO_RESPONSE', updated_at=$3 where campaign_id=$1 and invite_id=$2", [c.id, invite_id, now.toISOString()]);
          await logEvent(db, c.id, invite_id, "decision", { rule, from: inv.state, to: "NO_RESPONSE", note });
        };

        // Hard cutoff: close it so the summary lands within 2 hours. Anything still queued is cancelled.
        if (minutesSince(c.uploaded_at, now) >= env.hardCutoffMin) {
          await cancelPending(db, inv, "110-minute cutoff", false, now);
          await toNoResponse("T3-cutoff", `still open ${env.hardCutoffMin} min after upload`);
          report.cutoff++;
          return;
        }
        // Nothing to chase while one of our emails is still in the veto queue, or before the first one went out.
        if ((await pendingOutbox(db, c.id, invite_id)).length || !inv.last_outbound_at) return;

        const idle = minutesSince(inv.last_outbound_at, now);
        if (!inv.reminder_used && idle >= env.reminderAfterMin) {
          const snap = snapshotOf(inv);
          await db.query("update invites set state='REMINDED', reminder_used=true, updated_at=$3 where campaign_id=$1 and invite_id=$2",
            [c.id, invite_id, now.toISOString()]);
          await logEvent(db, c.id, invite_id, "decision", { rule: "T1-reminder", from: inv.state, to: "REMINDED" });
          inv.state = "REMINDED";
          inv.reminder_used = true;
          const res = await sendCreatorEmail(db, inv, cr, "reminder", now, {}, snap);
          if (!res.ok) await escalate(db, inv, cr, "Reminder email could not be sent", null, false, now, snap);
          report.reminders++;
          return;
        }
        // Measured from the latest email that actually went out: the reminder itself if the creator stayed silent.
        if (inv.reminder_used && idle >= env.noResponseAfterMin) {
          await toNoResponse("T2-no-response", `no reply ${env.noResponseAfterMin} min after our last email`);
          report.noResponse++;
        }
      });
    }

    // Summary: all invites final, nothing left in the veto queue, not yet sent. The flag is set in the same transaction.
    await tx(async (db) => {
      const [locked] = await db.query<CampaignRow>("select * from campaigns where id=$1 for update", [c.id]);
      if (!locked || locked.summary_sent || locked.status !== "ACTIVE") return;
      const rows = await db.query<{ invite_id: string; state: string; final_fee: number | null }>(
        "select invite_id, state, final_fee from invites where campaign_id=$1 order by row_order", [c.id]);
      if (rows.length === 0 || rows.some((r) => !isFinal(r.state))) return;
      const queued = await db.query("select 1 from outbox where campaign_id=$1 and status='PENDING' limit 1", [c.id]);
      if (queued.length) return;
      const body = rows.map((r) => summaryLine(r.invite_id, r.state, r.final_fee)).join("\n");
      const res = await sendEmail(db, { campaignId: c.id, inviteId: null, type: "summary", to: locked.manager_emails, subject: SUMMARY_SUBJECT, body }, now);
      if (!res.ok) return; // retried on the next tick
      await db.query("update campaigns set summary_sent=true, status='DONE' where id=$1", [c.id]);
      await logEvent(db, c.id, null, "summary_sent", { lines: rows.length, to: locked.manager_emails });
      report.summaries++;
    });
  }
  return report;
}
