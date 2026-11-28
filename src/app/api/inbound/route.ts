// Resend inbound webhook (email.received). The webhook carries metadata only; the body is fetched by id.
import { NextResponse } from "next/server";
import { Resend } from "resend";
import { Webhook } from "svix";
import { env } from "@/lib/env";
import { handleInbound } from "@/lib/inbound";

export const runtime = "nodejs";
export const maxDuration = 60;

const header = (h: Record<string, string> | null | undefined, name: string) => {
  if (!h) return null;
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  return k ? h[k] : null;
};

export async function POST(req: Request) {
  const raw = await req.text();
  type Evt = { type: string; data: { email_id: string; created_at?: string } };
  let evt: Evt;
  try {
    evt = new Webhook(env.resendWebhookSecret).verify(raw, {
      "svix-id": req.headers.get("svix-id") ?? "",
      "svix-timestamp": req.headers.get("svix-timestamp") ?? "",
      "svix-signature": req.headers.get("svix-signature") ?? "",
    }) as unknown as Evt;
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  if (evt.type !== "email.received") return NextResponse.json({ ignored: evt.type });

  const resend = new Resend(env.resendApiKey);
  const { data: email, error } = await resend.emails.receiving.get(evt.data.email_id);
  if (error || !email) return NextResponse.json({ error: "Could not fetch email body" }, { status: 502 }); // Resend retries

  const text = email.text ?? (email.html ?? "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
  const refs = header(email.headers, "references");
  const result = await handleInbound({
    providerId: email.id,
    messageIdHeader: email.message_id ?? header(email.headers, "message-id"),
    from: email.from,
    to: [...(email.to ?? []), ...(email.received_for ?? []), ...(email.cc ?? [])],
    subject: email.subject ?? "",
    text,
    inReplyTo: header(email.headers, "in-reply-to"),
    references: refs ? refs.split(/\s+/).filter(Boolean) : [],
    receivedAt: new Date(email.created_at ?? evt.data.created_at ?? Date.now()),
  });
  return NextResponse.json(result);
}
