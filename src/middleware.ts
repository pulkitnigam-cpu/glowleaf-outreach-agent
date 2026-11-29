import { NextResponse, type NextRequest } from "next/server";
import { isAuthed, SESSION_COOKIE } from "./lib/session";

export async function middleware(req: NextRequest) {
  if (await isAuthed(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/upload", "/campaigns/:path*", "/api/upload", "/api/simulate", "/api/campaigns/:path*", "/api/outbox", "/api/override"],
};
