import { NextResponse } from "next/server";
import { runTick } from "@/lib/tick";
import { safeEqual } from "@/lib/session";

export const runtime = "nodejs";
export const maxDuration = 300;

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const url = new URL(req.url);
  const given = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("secret") ?? "";
  if (!secret || !safeEqual(given, secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await runTick());
}
export const GET = handle;
export const POST = handle;
