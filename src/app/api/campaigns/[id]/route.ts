import { NextResponse } from "next/server";
import { getCampaignDetail } from "@/lib/campaign";
import { env } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const detail = await getCampaignDetail(id);
  if (!detail) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
  return NextResponse.json({ ...detail, config: { dryRun: env.dryRun, hardCutoffMin: env.hardCutoffMin, reminderAfterMin: env.reminderAfterMin, noResponseAfterMin: env.noResponseAfterMin, vetoMin: env.vetoMin } });
}
