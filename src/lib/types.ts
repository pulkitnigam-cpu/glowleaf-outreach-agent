export const OPEN_STATES = ["OFFERED", "AWAITING_CONFIRM", "COUNTERED", "CLARIFYING", "REMINDED"] as const;
export const FINAL_STATES = ["CONFIRMED", "DECLINED", "ESCALATED", "NO_RESPONSE"] as const;
export type OpenState = (typeof OPEN_STATES)[number];
export type FinalState = (typeof FINAL_STATES)[number];
export type InviteState = OpenState | FinalState;
export const isFinal = (s: string): s is FinalState => (FINAL_STATES as readonly string[]).includes(s);

export type CreatorEmailType =
  | "offer" | "agree_confirm" | "counter" | "confirmation" | "clarification"
  | "reminder" | "answer" | "decline_above_max" | "close" | "holding";
export type ManagerEmailType = "escalation" | "summary" | "upload_failed";
export type EmailType = CreatorEmailType | ManagerEmailType;

export interface InviteRow {
  campaign_id: string;
  invite_id: string;
  creator_id: string;
  campaign_name: string;
  deliverables: string;
  post_deadline: string | Date;
  manager_email: string;
  reply_token: string;
  state: InviteState;
  last_offer: number | null;
  final_fee: number | null;
  counter_used: boolean;
  clarify_used: boolean;
  reminder_used: boolean;
  last_outbound_at: string | Date | null;
  last_thread_message_id: string | null;
  escalation_reason: string | null;
  evidence_message_id: string | null;
  row_order: number;
  updated_at: string | Date;
}

export interface CreatorRow {
  campaign_id: string;
  creator_id: string;
  name: string;
  email: string;
  niche: string | null;
  standard_fee: number;
  max_fee: number;
}

export interface CampaignRow {
  id: string;
  file_name: string | null;
  uploaded_at: string | Date;
  status: "INVALID" | "ACTIVE" | "DONE";
  manager_emails: string[];
  summary_sent: boolean;
}

export interface Classification {
  intent: "accept" | "decline" | "fee_request" | "question" | "unclear";
  fee_inr: number | null;
  commits: boolean;
  special_requests: { type: "exclusivity" | "ad_reuse" | "other"; category?: string; text: string; covered_by_brief: boolean }[];
  opt_out: boolean;
  auto_reply: boolean;
  answer: string | null;
  confidence: number;
}
