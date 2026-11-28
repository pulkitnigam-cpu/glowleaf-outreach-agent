// Every email the system can send, in one file (spec §9).
// Bodies are fixed templates; Gemini only ever fills {answer} for R13.
import type { CreatorEmailType } from "./types";

export const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function formatDeadline(d: string | Date): string {
  const date = typeof d === "string" ? new Date(`${d.slice(0, 10)}T00:00:00Z`) : d;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

const SIGN_OFF = "\n\nTeam Glowleaf";

export interface CreatorVars {
  name: string;
  campaign: string;
  deliverables: string;
  deadline: string | Date;
  standard_fee?: number;
  max_fee?: number;
  fee?: number;
  last_offer?: number;
  answer?: string;
}

/** Subject is identical for the whole thread and always starts with the invite ID. Never "Re:". */
export const creatorSubject = (inviteId: string, name: string, campaign: string) =>
  `[${inviteId}] Glowleaf × ${name}: ${campaign}`;

export function creatorBody(type: CreatorEmailType, v: CreatorVars): string {
  const deadline = formatDeadline(v.deadline);
  const need = (k: keyof CreatorVars) => {
    const x = v[k];
    if (x === undefined || x === null) throw new Error(`template ${type} needs ${k}`);
    return x as number;
  };
  let body: string;
  switch (type) {
    case "offer":
      body = `Hi ${v.name}, Glowleaf would love you for *${v.campaign}*. Deliverables: ${v.deliverables}, posting by ${deadline}. Fee: ${rupees(need("standard_fee"))}. Reply yes to lock it in.`;
      break;
    case "agree_confirm":
      body = `${rupees(need("fee"))} works for us. Reply "yes" to confirm and we're set.`;
      break;
    case "counter":
      body = `We can go up to ${rupees(need("max_fee"))} for this one. Does that work?`;
      break;
    case "confirmation":
      body = `Confirmed: ${rupees(need("fee"))} for ${v.deliverables}, posting by ${deadline}. Thank you!`;
      break;
    case "clarification":
      body = `Just to be sure: are you happy to do ${v.deliverables} for ${rupees(need("last_offer"))}? A yes or no works.`;
      break;
    case "reminder":
      body = `Quick nudge on *${v.campaign}* at ${rupees(need("last_offer"))}. Let us know either way.`;
      break;
    case "answer": {
      const a = String(v.answer ?? "").trim().replace(/[.!\s]+$/, "");
      body = `${a}. Offer stands at ${rupees(need("last_offer"))}. Shall we lock it in?`;
      break;
    }
    case "decline_above_max":
      body = `Thanks, ${v.name}. We can't go above ${rupees(need("max_fee"))} this time, so we'll pass on this one. Hope to work together soon.`;
      break;
    case "close":
      body = `Thanks for getting back, ${v.name}. We'll leave this one here. Hope to collaborate soon.`;
      break;
    case "holding":
      body = `Thanks! We've passed your request to our brand manager, who'll get back to you.`;
      break;
  }
  return body + SIGN_OFF;
}

// ---------- Manager emails ----------

export const escalationSubject = (inviteId: string) => `ESCALATION [${inviteId}]`;

export function escalationBody(v: {
  name: string; email: string; campaign: string; lastOffer: number | null; quoted: string | null;
}) {
  const request = v.quoted ? `Request: "${v.quoted}"` : "Reply could not be processed automatically.";
  return [
    `Creator: ${v.name} (${v.email}) | Campaign: ${v.campaign} | Current offer: ${v.lastOffer != null ? rupees(v.lastOffer) : "-"}`,
    request,
    "Needs your decision. Nothing has been agreed or refused.",
  ].join("\n");
}

export const SUMMARY_SUBJECT = "Creator outreach summary";

export function summaryLine(inviteId: string, state: string, fee: number | null) {
  return `${inviteId} | ${state} | ${state === "CONFIRMED" && fee != null ? String(fee) : "-"}`;
}

export const UPLOAD_FAILED_SUBJECT = "Roster upload failed";

export function uploadFailedBody(errors: string[]) {
  return ["No emails were sent to creators. Fix these and re-upload:", ...errors.map((e) => `- ${e}`)].join("\n");
}
