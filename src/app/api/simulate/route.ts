// DRY_RUN only: inject a creator reply or run the timer, without real email.
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { env } from "@/lib/env";
import { q } from "@/lib/db";
import { handleInbound } from "@/lib/inbound";
import { runTick } from "@/lib/tick";
import { ClassificationSchema } from "@/lib/classifier";
import type { Classification } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!env.dryRun) return NextResponse.json({ error: "Simulation is only available when DRY_RUN=true" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as {
    tick?: boolean; campaignId?: string; inviteId?: string; text?: string; fromEmail?: string;
    classification?: unknown; failClassifier?: boolean;
  };
  if (body.tick) return NextResponse.json(await runTick());

  if (!body.campaignId || !body.inviteId || !body.text?.trim()) {
    return NextResponse.json({ error: "campaignId, inviteId and text are required" }, { status: 400 });
  }
  const [inv] = await q<{ reply_token: string; email: string; name: string; campaign_name: string }>(
    `select i.reply_token, c.email, c.name, i.campaign_name from invites i
       join creators c on c.campaign_id=i.campaign_id and c.creator_id=i.creator_id
      where i.campaign_id=$1 and i.invite_id=$2`, [body.campaignId, body.inviteId]);
  if (!inv) return NextResponse.json({ error: "Invite not found" }, { status: 404 });

  let forced: Classification | "FAIL" | undefined;
  if (body.failClassifier) forced = "FAIL";
  else if (body.classification) {
    const parsed = ClassificationSchema.safeParse(body.classification);
    if (!parsed.success) return NextResponse.json({ error: "classification does not match the schema" }, { status: 400 });
    forced = parsed.data as Classification;
  }
  const now = new Date();
  const result = await handleInbound({
    providerId: `sim_${randomUUID()}`,
    messageIdHeader: `<sim-${randomUUID()}@creator.local>`,
    from: body.fromEmail || inv.email,
    to: [`reply+${inv.reply_token}@${env.inboundDomain}`],
    subject: `Re: [${body.inviteId}] Glowleaf × ${inv.name}: ${inv.campaign_name}`,
    text: body.text,
    receivedAt: now,
  }, { now, forcedClassification: forced });
  return NextResponse.json(result);
}
