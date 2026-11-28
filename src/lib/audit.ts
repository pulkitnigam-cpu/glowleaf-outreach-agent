import type { Db } from "./db";

/** Audit log (spec §7): every inbound, Gemini output, decision and outbound goes here. */
export async function logEvent(db: Db, campaignId: string | null, inviteId: string | null, kind: string, payload: unknown = {}) {
  await db.query(
    "insert into events (campaign_id, invite_id, kind, payload) values ($1, $2, $3, $4)",
    [campaignId, inviteId, kind, JSON.stringify(payload ?? {})],
  );
}
