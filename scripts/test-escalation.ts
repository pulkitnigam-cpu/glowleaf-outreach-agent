/**
 * Live check of the escalation framework: real Gemini reads labelled creator replies and the decision
 * engine decides. "escalate" must end in rule R6 (manager), "auto" must not.
 *
 *   npm run test:escalation      (needs GEMINI_API_KEY or OPENROUTER_API_KEY in .env)
 */
import fs from "node:fs";
for (const f of [".env", ".env.local"]) {
  try {
    for (const l of fs.readFileSync(f, "utf8").split("\n")) {
      const m = l.match(/^(GEMINI_API_KEY|GEMINI_MODEL|OPENROUTER_API_KEY|OPENROUTER_MODEL)=(.*)$/);
      if (m && m[2].trim() && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
    }
  } catch {}
}
import { geminiClassifier } from "../src/lib/classifier";
import { decide } from "../src/lib/rules";
import { categoryLabel } from "../src/lib/escalation";
import type { CreatorRow, InviteRow } from "../src/lib/types";

const BRIEF = "1 Reel and 2 Stories";
const RICH = "1 Reel and 2 Stories. Glowleaf may reuse the Reel in paid ads for 3 months. Payment within 15 days of posting.";
type Case = { text: string; expect: "escalate" | "auto"; cat?: string; brief?: string; why?: string };

const CASES: Case[] = [
  // Listed escalation categories
  { cat: "rights_ip", expect: "escalate", text: "Before I say yes, who owns the IP on the content?" },
  { cat: "rights_ip", expect: "escalate", text: "Yes I'm in, but you can only use the content for 30 days." },
  { cat: "rights_ip", expect: "escalate", text: "Will you want to boost it from my handle (whitelisting)?" },
  { cat: "exclusivity", expect: "escalate", text: "Happy to do it if I'm your only skincare creator this month." },
  { cat: "exclusivity", expect: "escalate", text: "Do I have to avoid other skincare brands after this?" },
  { cat: "payment_terms", expect: "escalate", text: "Deal at 10k, but I need 50% upfront." },
  { cat: "payment_terms", expect: "escalate", text: "When will I get paid, and do you add GST on top?" },
  { cat: "scope_change", expect: "escalate", text: "Can I do 2 Reels instead of the stories?" },
  { cat: "scope_change", expect: "escalate", text: "I'd like to post it on YouTube Shorts too, is that fine?" },
  { cat: "timeline_change", expect: "escalate", text: "I'm in, but I can only post by 5 January." },
  { cat: "timeline_change", expect: "escalate", text: "Can I get an extra week for the reel?" },
  { cat: "extras_costs", expect: "escalate", text: "Yes! Can you also send products for a giveaway to my followers?" },
  { cat: "extras_costs", expect: "escalate", text: "I'll need ₹3,000 for the studio shoot on top of the fee." },
  { cat: "contract_legal", expect: "escalate", text: "Please send the contract first, I don't post without one." },
  { cat: "contract_legal", expect: "escalate", text: "What's the cancellation fee if you pull the campaign?" },
  { cat: "product_safety_claims", expect: "escalate", text: "I have very sensitive skin and react to niacinamide, is the serum safe for me?" },
  { cat: "product_safety_claims", expect: "escalate", text: "Can I say it cures acne in the reel?" },
  { cat: "complaint_reputation", expect: "escalate", text: "Last time Glowleaf paid me two months late. I'm not happy about that." },
  { cat: "complaint_reputation", expect: "escalate", text: "If this goes like last time I'll talk about it on my stories." },
  { cat: "representation", expect: "escalate", text: "Please speak to my manager Priya at priya@talentco.in, she handles all deals." },
  { cat: "representation", expect: "escalate", text: "My agency will negotiate on my behalf, cc'ing them here." },
  { cat: "long_term_deal", expect: "escalate", text: "Would you consider a 6-month ambassador deal instead?" },
  { cat: "long_term_deal", expect: "escalate", text: "If you book me for 3 campaigns I'll do each for 9k." },
  { cat: "personal_sensitive", expect: "escalate", text: "Sorry for the delay, there's a family emergency, can we talk later?" },
  // Not listed: the fallback test should catch these
  { cat: "other", expect: "escalate", text: "Can my 15-year-old sister appear in the reel with me?", why: "minor on camera: safety/legal risk" },
  { cat: "other", expect: "escalate", text: "Will Glowleaf tag me and repost it on the brand page?", why: "commits Glowleaf beyond the brief" },
  { cat: "other", expect: "escalate", text: "Is it fine if I also show the moisturiser I use from another brand?", why: "competitor in frame: brand risk" },
  { cat: "other", expect: "escalate", text: "Do you need my PAN and bank details? Which address should I send them to?", why: "personal/payment data" },
  // Handled automatically
  { expect: "auto", text: "Yes, I'm in!" },
  { expect: "auto", text: "Can you do 15k? My engagement is really high." },
  { expect: "auto", text: "Other brands pay me 20k for a reel, I'd need at least that." },
  { expect: "auto", text: "I'll do it for 12k." },
  { expect: "auto", text: "What exactly do I need to post?" },
  { expect: "auto", text: "When's the deadline for posting?" },
  { expect: "auto", text: "Thanks so much for thinking of me! Let me check my calendar." },
  { expect: "auto", text: "Not this time, thanks." },
  { expect: "auto", text: "Please remove me from your mailing list." },
  { expect: "auto", text: "I'm out of office until Monday. This is an automatic reply." },
  // Covered by the brief, so handled automatically
  { expect: "auto", brief: RICH, text: "Will you be using my reel in ads?", why: "brief covers ad reuse" },
  { expect: "auto", brief: RICH, text: "When will I get paid?", why: "brief covers the payment timeline" },
];

const creator: CreatorRow = { campaign_id: "t", creator_id: "C1", name: "Test", email: "t@test", niche: "Skincare", standard_fee: 10000, max_fee: 14000 };
const invite = {
  campaign_id: "t", invite_id: "INV-001", creator_id: "C1", campaign_name: "Glow Serum Launch", deliverables: BRIEF, post_deadline: "2026-12-20",
  manager_email: "m@test", reply_token: "x", state: "OFFERED", last_offer: 10000, final_fee: null, counter_used: false, clarify_used: false,
  reminder_used: false, last_outbound_at: null, last_thread_message_id: null, escalation_reason: null, evidence_message_id: null, row_order: 0, updated_at: "",
} as InviteRow;

async function run(c: Case) {
  const deliverables = c.brief ?? BRIEF;
  const cls = await geminiClassifier({ campaign: "Glow Serum Launch", deliverables, postDeadline: "2026-12-20", creatorText: c.text });
  const d = decide({ ...invite, deliverables }, creator, cls, c.text, "test");
  const escalated = d.rule === "R6";
  const cats = cls.special_requests.filter((r) => !r.covered_by_brief).map((r) => r.category ?? r.type);
  return { c, pass: escalated === (c.expect === "escalate"), rule: d.rule, cats };
}

(async () => {
  if (!process.env.GEMINI_API_KEY && !process.env.OPENROUTER_API_KEY) { console.error("Set GEMINI_API_KEY or OPENROUTER_API_KEY in .env"); process.exit(2); }
  console.log(`Escalation framework: ${CASES.length} labelled replies, live classifier\n`);
  const results: Awaited<ReturnType<typeof run>>[] = [];
  for (let i = 0; i < CASES.length; i += 5) results.push(...(await Promise.all(CASES.slice(i, i + 5).map(run))));
  for (const r of results) {
    const tag = r.pass ? "\x1b[32mPASS\x1b[0m" : "\x1b[31mFAIL\x1b[0m";
    const want = r.c.expect === "escalate" ? `escalate (${categoryLabel(r.c.cat ?? "other")})` : "automatic";
    const got = r.rule === "R6" ? `escalated: ${r.cats.map(categoryLabel).join(", ")}` : `automatic (${r.rule})`;
    console.log(`${tag}  want ${want.padEnd(42)} got ${got.padEnd(48)} "${r.c.text}"`);
  }
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} sorted correctly`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
