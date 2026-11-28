// Timers (spec §5 "On timer"): reminders, NO_RESPONSE, hard cutoff, summary.
import { q, tx } from "./db";
import { env } from "./env";
import { logEvent } from "./audit";
import { sendEmail } from "./mailer";
import { escalate, loadInviteForUpdate, sendCreatorEmail } from "./engine";
import { SUMMARY_SUBJECT, summaryLine } from "./templates";
import { OPEN_STATES, isFinal, type CampaignRow } from "./types";

const minutesSince = (t: string | Date | null, now: Date) => (t ? (now.getTime() - new Date(t).getTime()) / 60000 : Infinity);

export interface TickReport { reminders: number; noResponse: number; cutoff: number; summaries: number }

export async function runTick(now = new Date()): Promise<TickReport> {
  const report: TickReport = { reminders: 0, noResponse: 0, cutoff: 0, summaries: 0 };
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

        if (minutesSince(c.uploaded_at, now) >= env.hardCutoffMin) {
          await toNoResponse("T3-cutoff", `still open ${env.hardCutoffMin} min after upload`);
          report.cutoff++;
          return;
        }
        const idle = minutesSince(inv.last_outbound_at, now);
        if (!inv.reminder_used && idle >= env.reminderAfterMin) {
          await db.query("update invites set state='REMINDED', reminder_used=true, updated_at=$3 where campaign_id=$1 and invite_id=$2",
            [c.id, invite_id, now.toISOString()]);
          await logEvent(db, c.id, invite_id, "decision", { rule: "T1-reminder", from: inv.state, to: "REMINDED" });
          inv.state = "REMINDED";
          inv.reminder_used = true;
          const res = await sendCreatorEmail(db, inv, cr, "reminder", now);
          if (!res.ok) await escalate(db, inv, cr, "Reminder email could not be sent", null, false, now);
          report.reminders++;
          return;
        }
        // Measured from the latest outbound email — the reminder itself when the creator stayed silent.
        if (inv.reminder_used && idle >= env.noResponseAfterMin) {
          await toNoResponse("T2-no-response", `no reply ${env.noResponseAfterMin} min after our last email`);
          report.noResponse++;
        }
      });
    }

    // Summary: all invites final and not yet sent — flag set in the same transaction.
    await tx(async (db) => {
      const [locked] = await db.query<CampaignRow>("select * from campaigns where id=$1 for update", [c.id]);
      if (!locked || locked.summary_sent || locked.status !== "ACTIVE") return;
      const rows = await db.query<{ invite_id: string; state: string; final_fee: number | null }>(
        "select invite_id, state, final_fee from invites where campaign_id=$1 order by row_order", [c.id]);
      if (rows.length === 0 || rows.some((r) => !isFinal(r.state))) return;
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
