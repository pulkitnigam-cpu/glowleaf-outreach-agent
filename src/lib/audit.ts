import type { Db } from "./db";

export type Actor = "system" | "manager";

/** Audit log (spec §7): every inbound, Gemini output, decision and email goes here, with who did it. */
export async function logEvent(db: Db, campaignId: string | null, inviteId: string | null, kind: string, payload: unknown = {}, actor: Actor = "system") {
  await db.query(
    "insert into events (campaign_id, invite_id, kind, payload, actor) values ($1, $2, $3, $4, $5)",
    [campaignId, inviteId, kind, JSON.stringify(payload ?? {}), actor],
  );
}
