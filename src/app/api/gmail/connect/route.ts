// Starts the one-time Google sign-in that lets the agent send and read mail as GMAIL_SENDER.
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { authUrl } from "@/lib/gmail";
import { env } from "@/lib/env";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const origin = new URL(req.url).origin;
  if (!env.googleClientId || !env.googleClientSecret) {
    return NextResponse.redirect(`${origin}/connect?error=${encodeURIComponent("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET aren't set on the server yet.")}`);
  }
  const state = randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authUrl(origin, state));
  res.cookies.set("gl_oauth_state", state, { httpOnly: true, sameSite: "lax", secure: origin.startsWith("https"), path: "/", maxAge: 600 });
  return res;
}
