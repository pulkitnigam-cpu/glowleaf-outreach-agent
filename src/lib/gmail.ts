// Gmail / Google Workspace as the email provider, over OAuth (no password stored).
//
// - Connect: the account owner signs in once on /connect and allows two scopes: send mail, read mail.
//   Only the address in GMAIL_SENDER may connect. The refresh token is kept in the oauth_tokens table.
// - Send: Gmail API users.messages.send, from the connected address. Each creator email's Reply-To is
//   the same address with a tag (you+<token>@domain), which Gmail delivers to the same inbox.
// - Read: the timer polls the inbox for replies whose subject contains "INV" (so other mail is never read),
//   and hands each new one to the same pipeline as the Resend webhook.
import { q, tx, type Db } from "./db";
import { env } from "./env";
import { logEvent } from "./audit";

export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.send", "https://www.googleapis.com/auth/gmail.readonly"];
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const redirectUri = (origin: string) => `${origin}/api/gmail/callback`;

export function authUrl(origin: string, state: string) {
  const p = new URLSearchParams({
    client_id: env.googleClientId,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent", // always return a refresh token
    include_granted_scopes: "true",
    state,
    ...(env.gmailSender ? { login_hint: env.gmailSender } : {}),
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
}

/** Exchange the code from Google's redirect, check the account, store the refresh token. */
export async function finishConnect(code: string, origin: string): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: env.googleClientId, client_secret: env.googleClientSecret, redirect_uri: redirectUri(origin), grant_type: "authorization_code" }),
  });
  const tok = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; scope?: string; error_description?: string; error?: string };
  if (!res.ok || !tok.access_token) return { ok: false, error: `Google refused the sign-in: ${tok.error_description ?? tok.error ?? res.status}` };
  if (!tok.refresh_token) return { ok: false, error: "Google didn't return a long-lived token. Remove the app's access in your Google account and connect again." };
  const granted = (tok.scope ?? "").split(" ");
  if (!GMAIL_SCOPES.every((s) => granted.includes(s))) return { ok: false, error: "Both permissions are needed: send email and read email. Connect again and tick both boxes." };
  const prof = await fetch(`${API}/profile`, { headers: { authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json()) as { emailAddress?: string };
  const email = (prof.emailAddress ?? "").toLowerCase();
  if (!email) return { ok: false, error: "Couldn't read the Gmail address of that account." };
  if (!env.gmailSender) return { ok: false, error: "GMAIL_SENDER isn't set on the server, so no account can be connected yet." };
  if (email !== env.gmailSender) return { ok: false, error: `Only ${env.gmailSender} can be connected as the sender. You signed in as ${email}.` };
  await q(
    `insert into oauth_tokens (provider, email, refresh_token, scope, updated_at) values ('gmail', $1, $2, $3, now())
     on conflict (provider) do update set email=excluded.email, refresh_token=excluded.refresh_token, scope=excluded.scope, updated_at=now()`,
    [email, tok.refresh_token, tok.scope ?? ""],
  );
  cached = null;
  await tx((db) => logEvent(db, null, null, "gmail_connected", { email }));
  return { ok: true, email };
}

export async function connectedAccount(): Promise<{ email: string; updated_at: string } | null> {
  const [row] = await q<{ email: string; updated_at: string }>("select email, updated_at from oauth_tokens where provider='gmail'");
  return row ?? null;
}

let cached: { token: string; expires: number; email: string } | null = null;

/** `db` = the caller's open transaction, so the token read doesn't need a second connection. */
async function accessToken(db?: Db): Promise<{ token: string; email: string }> {
  if (cached && cached.expires > Date.now() + 60_000) return cached;
  const sql = "select email, refresh_token from oauth_tokens where provider='gmail'";
  const [row] = db ? await db.query<{ email: string; refresh_token: string }>(sql) : await q<{ email: string; refresh_token: string }>(sql);
  if (!row) throw new Error("Gmail isn't connected. Open /connect and connect the sender account.");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.googleClientId, client_secret: env.googleClientSecret, refresh_token: row.refresh_token, grant_type: "refresh_token" }),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`Gmail token refresh failed (${j.error ?? res.status}). Reconnect on /connect.`);
  cached = { token: j.access_token, expires: Date.now() + (j.expires_in ?? 3000) * 1000, email: row.email };
  return cached;
}

async function gmailFetch<T>(path: string, init: RequestInit = {}, db?: Db): Promise<T> {
  const { token } = await accessToken(db);
  const res = await fetch(`${API}${path}`, { ...init, headers: { ...(init.headers ?? {}), authorization: `Bearer ${token}`, "content-type": "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Gmail API ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return res.json() as Promise<T>;
}

/** The connected address with a tag: you+<token>@domain. Gmail delivers it to the same inbox. */
export async function gmailReplyAddress(token: string, db?: Db) {
  const { email } = await accessToken(db);
  const [local, domain] = email.split("@");
  return `${local}+${token}@${domain}`;
}

// ---------- send ----------

const b64url = (buf: Buffer) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const encodeHeader = (v: string) => (/^[\x20-\x7e]*$/.test(v) ? v : `=?UTF-8?B?${Buffer.from(v, "utf8").toString("base64")}?=`);

export function buildMime(m: { from: string; to: string[]; subject: string; text: string; replyTo?: string; inReplyTo?: string; references?: string }) {
  const lines = [
    `From: ${m.from}`,
    `To: ${m.to.join(", ")}`,
    `Subject: ${encodeHeader(m.subject)}`,
    ...(m.replyTo ? [`Reply-To: ${m.replyTo}`] : []),
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    ...(m.references ? [`References: ${m.references}`] : []),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    Buffer.from(m.text, "utf8").toString("base64").replace(/.{76}/g, "$&\r\n"),
  ];
  return lines.join("\r\n");
}

/** Display name from FROM_ADDRESS ("Glowleaf Collabs <…>"); the address is always the connected account. */
function fromHeader(email: string) {
  const name = env.fromAddress.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim() || "Glowleaf Collabs";
  return `${encodeHeader(name)} <${email}>`;
}

export async function sendGmail(m: { to: string[]; subject: string; text: string; replyTo?: string; inReplyTo?: string; references?: string; threadId?: string | null }, db?: Db) {
  const { email } = await accessToken(db);
  const raw = b64url(Buffer.from(buildMime({ ...m, from: fromHeader(email) }), "utf8"));
  const sent = await gmailFetch<{ id: string; threadId: string }>("/messages/send", { method: "POST", body: JSON.stringify({ raw, ...(m.threadId ? { threadId: m.threadId } : {}) }) }, db);
  // Gmail assigns its own Message-ID; read it back so replies (In-Reply-To) can be matched to this email.
  const meta = await gmailFetch<{ payload?: { headers?: { name: string; value: string }[] } }>(`/messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`, {}, db).catch(() => null);
  const messageIdHeader = meta?.payload?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value ?? null;
  return { id: sent.id, threadId: sent.threadId, messageIdHeader };
}

// ---------- read (polling) ----------

interface GPart { mimeType?: string; body?: { data?: string }; parts?: GPart[]; headers?: { name: string; value: string }[] }
interface GMessage { id: string; threadId: string; internalDate?: string; payload?: GPart }

const decode = (d?: string) => (d ? Buffer.from(d.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8") : "");
function findPart(p: GPart | undefined, mime: string): string | null {
  if (!p) return null;
  if (p.mimeType === mime && p.body?.data) return decode(p.body.data);
  for (const c of p.parts ?? []) { const f = findPart(c, mime); if (f) return f; }
  return null;
}
const htmlToText = (h: string) => h.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n").replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&quot;/g, '"');

export function parseGmailMessage(m: GMessage) {
  const hs = m.payload?.headers ?? [];
  const h = (n: string) => hs.filter((x) => x.name.toLowerCase() === n.toLowerCase()).map((x) => x.value);
  const addrs = (vals: string[]) => vals.flatMap((v) => v.split(",")).map((s) => s.trim()).filter(Boolean);
  const text = findPart(m.payload, "text/plain") ?? htmlToText(findPart(m.payload, "text/html") ?? "");
  return {
    providerId: `gmail:${m.id}`,
    messageIdHeader: h("Message-ID")[0] ?? null,
    from: h("From")[0] ?? "",
    to: addrs([...h("To"), ...h("Cc"), ...h("Delivered-To"), ...h("X-Original-To")]),
    subject: h("Subject")[0] ?? "",
    text,
    inReplyTo: h("In-Reply-To")[0] ?? null,
    references: (h("References")[0] ?? "").split(/\s+/).filter(Boolean),
    receivedAt: new Date(Number(m.internalDate ?? Date.now())),
  };
}

/** Look for new creator replies and process each once. Called by the timer every minute. */
export async function pollGmail(handle: (e: ReturnType<typeof parseGmailMessage>) => Promise<unknown>) {
  const list = await gmailFetch<{ messages?: { id: string }[] }>(`/messages?maxResults=50&q=${encodeURIComponent("in:inbox -from:me newer_than:3d subject:INV")}`);
  let processed = 0;
  for (const { id } of [...(list.messages ?? [])].reverse()) {
    const claimed = await q("insert into gmail_seen (id) values ($1) on conflict (id) do nothing returning id", [id]);
    if (!claimed.length) continue;
    try {
      const full = await gmailFetch<GMessage>(`/messages/${id}?format=full`);
      await handle(parseGmailMessage(full));
      processed++;
    } catch (e) {
      await q("delete from gmail_seen where id=$1", [id]); // retry on the next tick
      await tx((db) => logEvent(db, null, null, "gmail_poll_error", { id, error: String(e).slice(0, 300) }));
    }
  }
  return processed;
}
