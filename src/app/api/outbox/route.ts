// Veto queue actions: edit wording, cancel, or send now.
import { NextResponse } from "next/server";
import { cancelOutbox, editOutbox, sendNow } from "@/lib/manager";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { id?: string; action?: string; body?: string };
  if (!b.id) return NextResponse.json({ ok: false, error: "id is required" }, { status: 400 });
  const r = b.action === "edit" ? await editOutbox(b.id, b.body ?? "")
    : b.action === "cancel" ? await cancelOutbox(b.id)
    : b.action === "send" ? await sendNow(b.id)
    : { ok: false as const, error: "action must be edit, cancel or send" };
  return NextResponse.json(r, { status: r.ok ? 200 : 422 });
}
