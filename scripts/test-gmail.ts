/**
 * Gmail (OAuth) provider, end to end against a simulated Google: sign-in, Gmail API and the classifier.
 * Real code paths, in-memory Postgres, no network.   npm run test:gmail
 */
process.env.DATABASE_URL = "pglite://memory";
process.env.DRY_RUN = "false";
process.env.EMAIL_PROVIDER = "gmail";
process.env.GOOGLE_CLIENT_ID = "test-client";
process.env.GOOGLE_CLIENT_SECRET = "test-secret";
process.env.GMAIL_SENDER = "agent@uni.test";
process.env.OPENROUTER_API_KEY = "test-key"; // classifier goes through fetch, which we simulate
process.env.GEMINI_API_KEY = "";
process.env.FROM_ADDRESS = "Glowleaf Collabs <collabs@glowleaf.test>";
process.env.VETO_MIN = "0";

import * as XLSX from "xlsx";
import { q, resetDb } from "../src/lib/db";
import { processUpload } from "../src/lib/campaign";
import { runTick } from "../src/lib/tick";
import { finishConnect } from "../src/lib/gmail";

// ---------- simulated Google ----------
type Sent = { id: string; threadId: string; raw: string; mime: string };
const sent: Sent[] = [];
const inbox: { id: string; threadId: string; internalDate: string; headers: Record<string, string>; text: string }[] = [];
let profileEmail = "agent@uni.test";
const listQueries: string[] = [];
let seq = 0;

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const fromB64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const toB64url = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const mimeHeader = (mime: string, name: string) => mime.split("\r\n\r\n")[0].split("\r\n").find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`))?.slice(name.length + 1).trim();
const mimeBody = (mime: string) => Buffer.from(mime.split("\r\n\r\n").slice(1).join("").replace(/\r\n/g, ""), "base64").toString("utf8");

function classify(text: string) {
  const base = { intent: "unclear", fee_inr: null, commits: false, special_requests: [], opt_out: false, auto_reply: false, answer: null, confidence: 0.95 };
  if (/12k/i.test(text)) return { ...base, intent: "fee_request", fee_inr: 12000 };
  if (/\bIP\b/.test(text)) return { ...base, intent: "question", special_requests: [{ type: "other", category: "rights_ip", text: "who owns the IP", covered_by_brief: false }] };
  if (/^yes/i.test(text.trim())) return { ...base, intent: "accept" };
  return base;
}

const realFetch = globalThis.fetch;
const stubFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? "GET").toUpperCase();
  if (url === "https://oauth2.googleapis.com/token") {
    const p = new URLSearchParams(String(init?.body));
    if (p.get("grant_type") === "authorization_code") return json({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, scope: "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly" });
    return json({ access_token: "at-2", expires_in: 3600 });
  }
  if (url.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/")) {
    const path = url.slice("https://gmail.googleapis.com/gmail/v1/users/me/".length);
    if (path === "profile") return json({ emailAddress: profileEmail });
    if (path === "messages/send" && method === "POST") {
      const b = JSON.parse(String(init?.body)) as { raw: string; threadId?: string };
      const id = `out${++seq}`;
      const threadId = b.threadId ?? `thread${seq}`;
      sent.push({ id, threadId, raw: b.raw, mime: fromB64url(b.raw) });
      return json({ id, threadId });
    }
    const meta = path.match(/^messages\/(out\d+)\?format=metadata/);
    if (meta) return json({ payload: { headers: [{ name: "Message-ID", value: `<${meta[1]}@mail.gmail.com>` }] } });
    if (path.startsWith("messages?")) {
      const qs = new URL(url).searchParams.get("q") ?? "";
      listQueries.push(qs);
      const subjectFilter = /subject:INV/.test(qs);
      return json({ messages: inbox.filter((m) => !subjectFilter || /INV/.test(m.headers.Subject)).map((m) => ({ id: m.id })) });
    }
    const full = path.match(/^messages\/(in\d+)\?format=full/);
    if (full) {
      const m = inbox.find((x) => x.id === full[1])!;
      return json({ id: m.id, threadId: m.threadId, internalDate: m.internalDate, payload: {
        mimeType: "multipart/alternative", headers: Object.entries(m.headers).map(([name, value]) => ({ name, value })),
        parts: [{ mimeType: "text/plain", body: { data: toB64url(m.text) } }, { mimeType: "text/html", body: { data: toB64url(`<p>${m.text}</p>`) } }] } });
    }
    return json({ error: `unhandled ${path}` }, 404);
  }
  if (url === "https://openrouter.ai/api/v1/chat/completions") {
    const b = JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] };
    const text = b.messages.find((m) => m.role === "user")!.content.replace(/<\/?reply>/g, "");
    return json({ choices: [{ message: { content: JSON.stringify(classify(text)) } }] });
  }
  return realFetch(input, init);
}) as typeof fetch;

// ---------- test ----------
const results: { id: string; title: string; problems: string[] }[] = [];
const check = (id: string, title: string, problems: (string | false | null | undefined)[]) => results.push({ id, title, problems: problems.filter(Boolean) as string[] });

function reply(n: number, from: string, toSent: Sent, text: string, minutesAfter: number) {
  inbox.push({
    id: `in${n}`, threadId: toSent.threadId, internalDate: String(Date.now() + minutesAfter * 60000),
    headers: {
      From: from, To: mimeHeader(toSent.mime, "Reply-To")!, Subject: `Re: [${/\[(INV-\d+)\]/.exec(decodeSubject(mimeHeader(toSent.mime, "Subject")!))![1]}] Glowleaf`,
      "Message-ID": `<in${n}@creator.test>`, "In-Reply-To": `<${toSent.id}@mail.gmail.com>`, References: `<${toSent.id}@mail.gmail.com>`,
    },
    text: `${text}\n\nOn Mon, Glowleaf Collabs wrote:\n> Fee: ₹10,000`,
  });
}
const decodeSubject = (s: string) => s.replace(/=\?UTF-8\?B\?([^?]+)\?=/g, (_, b) => Buffer.from(b, "base64").toString("utf8"));

(async () => {
  console.log("Gmail provider test (simulated Google)");
  await q("select 1"); // start the in-memory database before swapping fetch (it loads its engine with fetch)
  globalThis.fetch = stubFetch;
  // G1: connect rules
  profileEmail = "someone.else@uni.test";
  const wrong = await finishConnect("code", "https://app.test");
  profileEmail = "agent@uni.test";
  const right = await finishConnect("code", "https://app.test");
  const [tok] = await q<{ email: string; refresh_token: string }>("select email, refresh_token from oauth_tokens where provider='gmail'");
  check("G1", "Only GMAIL_SENDER can connect; token stored", [wrong.ok && "wrong account accepted", !right.ok && `right account refused: ${"error" in right ? right.error : ""}`, tok?.email !== "agent@uni.test" && "token not stored"]);

  // G2: offers go out through Gmail with the right headers
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["creator_id", "name", "email", "niche", "standard_fee", "max_fee"],
    ["C1", "Riya Kapoor", "riya@creator.test", "Skincare", 10000, 14000], ["C2", "Kabir Shah", "kabir@creator.test", "Beauty", 10000, 14000]]), "Creators");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
    ["INV-001", "C1", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@glowleaf.test"],
    ["INV-002", "C2", "Glow Serum Launch", "1 Reel and 2 Stories", "2026-12-20", "manager@glowleaf.test"]]), "Invitations");
  const up = await processUpload("r.xlsx", new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" })), new Date());
  const offer = sent[0];
  const [inv1] = await q<{ reply_token: string; provider_thread_id: string }>("select reply_token, provider_thread_id from invites where campaign_id=$1 and invite_id='INV-001'", [up.campaignId]);
  check("G2", "Offers sent via Gmail: From, tagged Reply-To, UTF-8 subject, body, thread saved", [
    up.offersSent !== 2 && `offersSent ${up.offersSent}`,
    sent.length !== 2 && `${sent.length} Gmail sends`,
    mimeHeader(offer.mime, "From") !== "Glowleaf Collabs <agent@uni.test>" && `From: ${mimeHeader(offer.mime, "From")}`,
    mimeHeader(offer.mime, "Reply-To") !== `agent+${inv1.reply_token}@uni.test` && `Reply-To: ${mimeHeader(offer.mime, "Reply-To")}`,
    decodeSubject(mimeHeader(offer.mime, "Subject")!) !== "[INV-001] Glowleaf × Riya Kapoor: Glow Serum Launch" && "subject",
    !mimeBody(offer.mime).includes("Fee: ₹10,000") && "body",
    inv1.provider_thread_id !== offer.threadId && "thread id not saved",
  ]);

  // G3: a reply is read once, answered in the same thread, and other mail is never touched
  reply(1, "Riya Kapoor <riya@creator.test>", offer, "Could you do 12k?", 2);
  inbox.push({ id: "in2", threadId: "personal", internalDate: String(Date.now()), headers: { From: "friend@x.test", To: "agent@uni.test", Subject: "Dinner tonight?", "Message-ID": "<p@x>" }, text: "hi" });
  const t1 = await runTick(new Date());
  const t2 = await runTick(new Date());
  const answer = sent.find((s) => decodeSubject(mimeHeader(s.mime, "Subject")!).startsWith("[INV-001]") && mimeBody(s.mime).includes("₹12,000"));
  const [st1] = await q<{ state: string }>("select state from invites where campaign_id=$1 and invite_id='INV-001'", [up.campaignId]);
  const inRows = await q("select 1 from messages where direction='in'");
  check("G3", "Reply read once and answered in the same thread; personal mail ignored", [
    t1.inbound !== 1 && `first poll processed ${t1.inbound}`, t2.inbound !== 0 && `second poll processed ${t2.inbound}`,
    st1.state !== "AWAITING_CONFIRM" && `state ${st1.state}`,
    !answer && "no ₹12,000 reply sent",
    answer && answer.threadId !== offer.threadId && "reply not in the offer's thread",
    answer && mimeHeader(answer.mime, "In-Reply-To") !== "<in1@creator.test>" && `In-Reply-To ${answer && mimeHeader(answer.mime, "In-Reply-To")}`,
    inRows.length !== 1 && `${inRows.length} inbound rows stored`,
    !listQueries.every((x) => x.includes("subject:INV") && x.includes("-from:me")) && "inbox query not limited",
  ]);

  // G4: confirm, then an IP question from the other creator escalates to the manager
  reply(3, "riya@creator.test", answer!, "Yes, confirmed!", 4);
  reply(4, "Kabir Shah <kabir@creator.test>", sent[1], "Before I say yes, who owns the IP?", 4);
  await runTick(new Date());
  const [s1] = await q<{ state: string; final_fee: number }>("select state, final_fee from invites where campaign_id=$1 and invite_id='INV-001'", [up.campaignId]);
  const [s2] = await q<{ state: string; escalation_reason: string }>("select state, escalation_reason from invites where campaign_id=$1 and invite_id='INV-002'", [up.campaignId]);
  const esc = sent.find((s) => decodeSubject(mimeHeader(s.mime, "Subject")!) === "ESCALATION [INV-002]");
  const holding = sent.find((s) => decodeSubject(mimeHeader(s.mime, "Subject")!).startsWith("[INV-002]") && mimeBody(s.mime).includes("brand manager"));
  check("G4", "Deal confirmed at ₹12,000; IP question escalated to the manager with a holding note", [
    !(s1.state === "CONFIRMED" && s1.final_fee === 12000) && `INV-001 ${s1.state} ${s1.final_fee}`,
    s2.state !== "ESCALATED" && `INV-002 ${s2.state}`,
    !esc && "no escalation email", esc && mimeHeader(esc.mime, "To") !== "manager@glowleaf.test" && "escalation to wrong address",
    esc && mimeHeader(esc.mime, "Reply-To") && "escalation should not carry a creator Reply-To",
    !holding && "no holding note",
    !/Content rights and IP/.test(s2.escalation_reason ?? "") && `reason ${s2.escalation_reason}`,
  ]);

  // G5: the summary goes out through Gmail once everything is final
  await q("update invites set state='NO_RESPONSE' where state not in ('CONFIRMED','DECLINED','ESCALATED','NO_RESPONSE')");
  await runTick(new Date());
  const summary = sent.filter((s) => decodeSubject(mimeHeader(s.mime, "Subject")!) === "Creator outreach summary");
  check("G5", "Summary sent once through Gmail", [summary.length !== 1 && `${summary.length} summaries`,
    summary[0] && !mimeBody(summary[0].mime).includes("INV-001 | CONFIRMED | 12000") && "summary line missing"]);

  console.log("");
  for (const r of results) console.log(`${r.problems.length ? "\x1b[31mFAIL\x1b[0m" : "\x1b[32mPASS\x1b[0m"}  ${r.id}  ${r.title}${r.problems.length ? `\n        ${r.problems.join("; ")}` : ""}`);
  const failed = results.filter((r) => r.problems.length).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  await resetDb();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
