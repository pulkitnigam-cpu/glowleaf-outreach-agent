import { NextResponse, after } from "next/server";
import { getCampaignDetail } from "@/lib/campaign";
import { env } from "@/lib/env";
import { maybeTick } from "@/lib/autotick";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const detail = await getCampaignDetail(id);
  if (!detail) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  // Backup timer: runs after the response is sent, at most once a minute across all viewers.
  if ((detail.campaign as { status?: string }).status === "ACTIVE") after(() => maybeTick().catch(() => {}));
  return NextResponse.json({ ...detail, config: { dryRun: env.dryRun, hardCutoffMin: env.hardCutoffMin, reminderAfterMin: env.reminderAfterMin, noResponseAfterMin: env.noResponseAfterMin, vetoMin: env.vetoMin } });
}
