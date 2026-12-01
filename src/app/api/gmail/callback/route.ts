// Google redirects here after the sign-in. Checks the state, stores the token, returns to /connect.
import { NextResponse, type NextRequest } from "next/server";
import { finishConnect } from "@/lib/gmail";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const back = (q: string) => {
    const res = NextResponse.redirect(`${url.origin}/connect?${q}`);
    res.cookies.delete("gl_oauth_state");
    return res;
  };
  const err = url.searchParams.get("error");
  if (err) return back(`error=${encodeURIComponent(err === "access_denied" ? "The sign-in was cancelled." : `Google returned: ${err}`)}`);
  const state = url.searchParams.get("state");
  if (!state || state !== req.cookies.get("gl_oauth_state")?.value) return back(`error=${encodeURIComponent("The sign-in expired or came from another tab. Try again.")}`);
  const code = url.searchParams.get("code");
  if (!code) return back(`error=${encodeURIComponent("Google didn't return a code. Try again.")}`);
  const r = await finishConnect(code, url.origin);
  return r.ok ? back(`connected=${encodeURIComponent(r.email)}`) : back(`error=${encodeURIComponent(r.error)}`);
}
