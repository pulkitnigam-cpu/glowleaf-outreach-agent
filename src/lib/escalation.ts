// Escalation framework: what goes to the manager, what the agent handles by email on its own.
// Single source for the Gemini prompt, the README and the labelled escalation test.
//
// How it is enforced: Gemini lists each escalation topic it finds as a special request with a category.
// Code (rule R6) escalates any special request the brief doesn't explicitly cover: an ESCALATION email
// to the manager with the creator's words quoted, and a holding note to the creator. Nothing is agreed or refused.

export const ESCALATE_CATEGORIES = [
  { id: "rights_ip", label: "Content rights and IP", examples: "who owns the content or IP, usage or licensing period, reuse in ads, whitelisting or boosting from their handle, raw files, editing their content" },
  { id: "exclusivity", label: "Exclusivity", examples: "only brand in a category, non-compete, not working with competitors for a period" },
  { id: "payment_terms", label: "Payment terms", examples: "advance or upfront payment, payment timeline, invoicing or GST, payment method, late fees, part payment. The fee amount itself is not this" },
  { id: "scope_change", label: "Changes to the deliverables", examples: "more, fewer or different posts, another platform, a different format, combining with another brand, a giveaway" },
  { id: "timeline_change", label: "Changes to the deadline", examples: "wants an extension or a different posting date, can't post by the deadline. Asking what the deadline is, is not this" },
  { id: "extras_costs", label: "Extras and costs", examples: "free product or PR kit beyond the brief, travel, shoot or production costs, expenses, products for their followers" },
  { id: "contract_legal", label: "Contract and legal", examples: "contract, NDA, agreement terms, cancellation or kill fee, liability, ad disclosure or compliance questions" },
  { id: "product_safety_claims", label: "Product safety and claims", examples: "allergies, sensitive skin, reactions, ingredients, pregnancy, medical claims, what they may claim about the product" },
  { id: "complaint_reputation", label: "Complaints and reputation", examples: "complaint about Glowleaf or a past collaboration, threat of a public call-out or legal action, abusive messages" },
  { id: "representation", label: "Agent or third party", examples: "talk to my agent or manager, a different person or email address should handle this, an agency negotiating for them" },
  { id: "long_term_deal", label: "Long-term or bundled deal", examples: "ambassador programme, retainer, several campaigns together, a package price across campaigns" },
  { id: "personal_sensitive", label: "Personal or sensitive", examples: "personal safety, harassment, health or family emergencies, requests for personal data" },
] as const;

export const AUTOMATIC_TOPICS = [
  "A yes or no to the offer.",
  "Any fee: asking, committing, ranges, or arguing for more (audience size, other brands, urgency). Code applies the fee limits.",
  "Questions answered by the campaign, deliverables or deadline given (for example, what to post and by when).",
  "Vague or unclear replies (one clarifying question, decided by code).",
  "Declines, opt-outs and out-of-office replies.",
  "Thanks, greetings and small talk with nothing else in them.",
];

/** The test for anything not on either list. */
export const FALLBACK_TEST = `For anything not listed, escalate if agreeing to it OR refusing it would:
  (a) commit Glowleaf to anything beyond the fee and the deliverables in the brief,
  (b) involve money other than the creator's fee,
  (c) carry legal, safety or reputational risk, or
  (d) need information or authority an email assistant doesn't have.
  Otherwise it is handled automatically. If you are unsure, escalate.`;

export type EscalationCategory = (typeof ESCALATE_CATEGORIES)[number]["id"] | "other";
export const CATEGORY_IDS = [...ESCALATE_CATEGORIES.map((c) => c.id), "other"] as unknown as [EscalationCategory, ...EscalationCategory[]];
export const categoryLabel = (id: string) => ESCALATE_CATEGORIES.find((c) => c.id === id)?.label ?? "Other (outside the brief)";

/** The framework as it appears in the Gemini prompt. */
export function frameworkForPrompt(): string {
  return [
    "ESCALATION FRAMEWORK. A special request is any topic the manager must decide. List one for each topic below that the reply raises,",
    "whether they ask a question about it, set a condition, or demand it (\"yes, but…\" still counts):",
    ...ESCALATE_CATEGORIES.map((c) => `  - ${c.id}: ${c.label}. e.g. ${c.examples}.`),
    "  - other: anything else that fails the test below.",
    "These are handled automatically and are NOT special requests:",
    ...AUTOMATIC_TOPICS.map((t) => `  - ${t}`),
    FALLBACK_TEST,
    "covered_by_brief = true only if the deliverables text explicitly covers that exact point; then it is not escalated.",
  ].join("\n");
}
