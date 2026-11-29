// Manager override of an invite's final outcome. No email is sent.
import { NextResponse } from "next/server";
import { overrideOutcome } from "@/lib/manager";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { campaignId?: string; inviteId?: string; state?: string; fee?: number | null; reason?: string };
  if (!b.campaignId || !b.inviteId || !b.state) return NextResponse.json({ ok: false, error: "campaignId, inviteId and state are required" }, { status: 400 });
  const r = await overrideOutcome(b.campaignId, b.inviteId, { state: b.state, fee: b.fee ?? null, reason: b.reason ?? "" });
  return NextResponse.json(r, { status: r.ok ? 200 : 422 });
}
