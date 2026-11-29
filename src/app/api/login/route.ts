import { NextResponse } from "next/server";
import { safeEqual, sessionToken, SESSION_COOKIE } from "@/lib/session";

export async function POST(req: Request) {
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  const expected = process.env.UPLOAD_PASSWORD;
  if (!expected) return NextResponse.json({ error: "Set UPLOAD_PASSWORD on the server before turning dry run off" }, { status: 500 });
  if (!password || !safeEqual(password, expected)) {
    await new Promise((r) => setTimeout(r, 400));
    return NextResponse.json({ error: "That password isn't right" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await sessionToken(expected), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 12 });
  return res;
}
