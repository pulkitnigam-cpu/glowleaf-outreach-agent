// Pure decision rules (spec §5, R3–R15). No I/O — shared by the server engine and the landing-page demo.
import { moneyAmounts } from "./money";
import { categoryLabel } from "./escalation";
import type { Classification, CreatorEmailType, CreatorRow, InviteRow, InviteState } from "./types";

export type RuleId = "R1" | "R2" | "R3" | "R4" | "R5" | "R6" | "R7" | "R8" | "R9" | "R10" | "R11" | "R12" | "R13" | "R14" | "R15";

export interface Decision {
  rule: RuleId;
  state?: InviteState;
  set?: Partial<Pick<InviteRow, "last_offer" | "final_fee" | "counter_used" | "clarify_used" | "escalation_reason" | "evidence_message_id">>;
  creatorEmail?: { type: CreatorEmailType; vars?: { fee?: number; answer?: string } };
  escalate?: { quoted: string | null; holding: boolean };
  optOut?: boolean;
  note?: string;
}

export const CONFIDENCE_MIN = 0.7;
/** Minimum classifier confidence for a reply to create a deal (CONFIRMED). */
export const CONFIRM_MIN = 0.85;

export function quoteForManager(text: string) {
  const t = text.replace(/\s+/g, " ").trim().replace(/"/g, "'");
  return t.length > 600 ? `${t.slice(0, 597)}...` : t;
}

/**
 * Pure decision function: first matching rule wins (R3–R15; R1/R2 are handled before classification).
 * `c === null` means the classifier failed after its retry (R5).
 */
export function decide(inv: InviteRow, cr: CreatorRow, c: Classification | null, replyText: string, inboundId: string): Decision {
  if (!c) return { rule: "R5", state: "ESCALATED", set: { escalation_reason: "Reply could not be processed automatically" }, escalate: { quoted: null, holding: false } };
  if (c.auto_reply) return { rule: "R3", note: "auto-reply ignored; timers continue" };
  if (c.opt_out) return { rule: "R4", state: "DECLINED", optOut: true, note: "opt-out: no email, not even a close" };

  const outside = c.special_requests.filter((r) => !r.covered_by_brief);
  if (outside.length) {
    return {
      rule: "R6", state: "ESCALATED",
      set: { escalation_reason: outside.map((r) => `${categoryLabel(r.category ?? r.type)}: ${r.text}`).join("; ") },
      escalate: { quoted: quoteForManager(replyText), holding: true },
    };
  }

  // Re-validate the classifier. A fee must be a positive integer, else the reply is treated as unclear.
  let intent = c.intent;
  let fee: number | null = c.fee_inr;
  if (fee !== null && !(Number.isInteger(fee) && fee > 0)) { fee = null; intent = "unclear"; }
  if (c.confidence < CONFIDENCE_MIN) { intent = "unclear"; fee = null; }
  const lastOffer = inv.last_offer ?? cr.standard_fee;

  // A deal needs an explicit yes read with confidence ≥ 0.85. A "yes" read with less certainty
  // is treated as unclear: one clarification, then the usual rules.
  const wouldConfirm = (intent === "accept" && (fee === null || fee === lastOffer)) || (intent !== "unclear" && fee !== null && fee <= cr.max_fee && c.commits);
  if (wouldConfirm && c.confidence < CONFIRM_MIN) { intent = "unclear"; fee = null; }

  if (intent === "accept" && (fee === null || fee === lastOffer)) {
    return { rule: "R7", state: "CONFIRMED", set: { final_fee: lastOffer, evidence_message_id: inboundId }, creatorEmail: { type: "confirmation", vars: { fee: lastOffer } } };
  }
  if (fee !== null && intent !== "unclear") {
    if (fee <= cr.max_fee && c.commits) {
      return { rule: "R8", state: "CONFIRMED", set: { final_fee: fee, last_offer: fee, evidence_message_id: inboundId }, creatorEmail: { type: "confirmation", vars: { fee } } };
    }
    if (fee <= cr.max_fee) {
      return { rule: "R9", state: "AWAITING_CONFIRM", set: { last_offer: fee }, creatorEmail: { type: "agree_confirm", vars: { fee } } };
    }
    if (!inv.counter_used) {
      return { rule: "R10", state: "COUNTERED", set: { last_offer: cr.max_fee, counter_used: true }, creatorEmail: { type: "counter" } };
    }
    return { rule: "R11", state: "DECLINED", creatorEmail: { type: "decline_above_max" } };
  }
  if (intent === "decline") return { rule: "R12", state: "DECLINED", creatorEmail: { type: "close" } };

  // R13: only if the answer came from the facts given AND carries no money (Gemini never sees fees).
  const answer = c.answer?.trim();
  if (intent === "question" && answer && moneyAmounts(answer).length === 0 && !/\d{4,}/.test(answer.replace(/\b20\d\d\b/g, ""))) {
    return { rule: "R13", creatorEmail: { type: "answer", vars: { answer } } };
  }
  if (!inv.clarify_used) return { rule: "R14", state: "CLARIFYING", set: { clarify_used: true }, creatorEmail: { type: "clarification" } };
  return { rule: "R15", state: "DECLINED", creatorEmail: { type: "close" } };
}

