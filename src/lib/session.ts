// Password session for the upload page and dashboard (UPLOAD_PASSWORD). Edge-safe (Web Crypto).
export const SESSION_COOKIE = "gl_session";

export async function sessionToken(password: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("glowleaf-session-v1"));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const dryRun = () => (process.env.DRY_RUN || "false").toLowerCase() === "true";

/**
 * The login is optional only in dry run. With no UPLOAD_PASSWORD and DRY_RUN=true every page is open.
 * With DRY_RUN=false a password is always required; if none is set, nobody can get in (fail closed),
 * because an open dashboard could then send real emails and change deals.
 */
export const authRequired = () => Boolean(process.env.UPLOAD_PASSWORD) || !dryRun();

export async function isAuthed(cookieValue: string | undefined): Promise<boolean> {
  const pw = process.env.UPLOAD_PASSWORD;
  if (!pw) return dryRun();
  if (!cookieValue) return false;
  return safeEqual(cookieValue, await sessionToken(pw));
}
