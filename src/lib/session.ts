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

/** The login is optional: with no UPLOAD_PASSWORD set, every page is open. */
export const authRequired = () => Boolean(process.env.UPLOAD_PASSWORD);

export async function isAuthed(cookieValue: string | undefined): Promise<boolean> {
  const pw = process.env.UPLOAD_PASSWORD;
  if (!pw) return true;
  if (!cookieValue) return false;
  return safeEqual(cookieValue, await sessionToken(pw));
}
