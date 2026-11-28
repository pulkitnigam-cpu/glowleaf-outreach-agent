# Glowleaf Creator Outreach Agent

The manager uploads one Excel roster. The agent emails every creator, negotiates inside each creator's approved fee, escalates what needs her decision, and sends **one summary within 2 hours** with every invite accounted for.

Stack: Next.js 15 (App Router, TypeScript) on Vercel · Neon Postgres · Resend (send + inbound) · Gemini (classification only) · SheetJS · Vercel Cron → `/api/tick`.
UI: Tailwind v4, Motion (layout animations, springs, scroll-linked progress), Lenis (smooth scroll on the landing page), NumberFlow (rolling numbers).

## Where things live

| Spec | File |
|---|---|
| §4 schema | `db/migration.sql` |
| §6 upload validation | `src/lib/excel.ts` |
| §7 send gate (the only way an email leaves) | `src/lib/mailer.ts` |
| §9 every email template, in one file | `src/lib/templates.ts` |
| §8 Gemini classifier (never sees fees) | `src/lib/classifier.ts` |
| §5 decision rules R3–R15 (pure function) | `src/lib/rules.ts` |
| §5 applying decisions, escalation | `src/lib/engine.ts` |
| §3 inbound routing, dedupe, quoted-history strip | `src/lib/inbound.ts` |
| §5 timers: reminder, no response, cutoff, summary | `src/lib/tick.ts` |
| Upload → offers | `src/lib/campaign.ts` |
| §12 tests T1–T18, V1–V6 | `scripts/test-cases.ts` |

Routes: `/` landing · `/login` · `/upload` · `/campaigns` · `/campaigns/[id]` (live dashboard, thread + audit log per invite, dry-run reply simulator) · `POST /api/upload` · `POST /api/inbound` (Resend webhook) · `GET|POST /api/tick` (cron) · `POST /api/simulate` (DRY_RUN only).

## Run it locally (no accounts needed)

```bash
npm install
cp .env.example .env.local
# in .env.local set:  DATABASE_URL=pglite://./.pglite  DRY_RUN=true  UPLOAD_PASSWORD=anything  CRON_SECRET=anything
npm run dev
```

`pglite://` runs a real Postgres in-process (WASM), so you don't need Neon to try it. Open `/upload`, sign in with `UPLOAD_PASSWORD`, and upload `samples/glowleaf-demo-roster.xlsx` (or `samples/glowleaf-broken-roster.xlsx` to see validation). Regenerate samples with `npx tsx scripts/make-samples.ts manager@you.com you@gmail.com` — creator emails become `you+riya@gmail.com` etc. so a live run lands in inboxes you control.

In DRY_RUN, emails are recorded (visible in each invite's drawer) instead of sent. On the campaign page, open any invite and use **Reply as …** to inject a creator reply. Presets carry the classification Gemini should return; free text goes to Gemini. **Run timers now** does what the cron does.

## Tests

```bash
npm run test:cases               # T1–T18, V1–V6 + robustness checks, fixture classifications, in-memory Postgres
npm run test:cases -- --live-llm # same, but real Gemini classifies each reply text (needs GEMINI_API_KEY in .env)
```

Fixture mode tests the deterministic engine, gate, timers and summary exactly. Live mode adds Gemini's reading of the actual reply text (T18 always forces a failure).

## Deploy

1. **Resend domain (blocker for live sending).** Verify your own domain for sending. Without it Resend only delivers to the account owner's address.
2. **Resend receiving.** Enable receiving on a domain or subdomain (this is `INBOUND_DOMAIN`). Add a webhook for `email.received` → `https://<your-app>/api/inbound` and copy its signing secret into `RESEND_WEBHOOK_SECRET`.
3. **Neon.** Create a project, put the pooled connection string in `DATABASE_URL`, run `npm run db:migrate`.
4. **Gemini.** Create an API key → `GEMINI_API_KEY`. Set `GEMINI_MODEL` to the current Flash model.
5. **Vercel.** Import the repo and add every variable from `.env.example`. Keep `DRY_RUN=true` until steps 1–2 are done, then set it to `false`.
6. **Timers every 1–5 minutes.** Vercel Hobby only allows a daily cron, so `vercel.json` runs `/api/tick` once a day as a safety net. For the real schedule, use one of these:
   - **GitHub Actions** (`.github/workflows/tick.yml`, every 5 minutes): add repository secrets `TICK_URL` = `https://<your-app>/api/tick` and `CRON_SECRET`. Pushing this file needs `gh auth refresh -s workflow`.
   - **cron-job.org** (every minute, more punctual than Actions): call `https://<your-app>/api/tick?secret=<CRON_SECRET>`.
   - **Vercel Pro**: change the schedule in `vercel.json` to `* * * * *`.

**Login.** Setting `UPLOAD_PASSWORD` puts the upload page, campaign pages, `/api/upload`, `/api/simulate` and `/api/campaigns` behind a password. Leaving it empty makes them open to anyone, which is how the demo deployment runs. With `DRY_RUN=false`, an open site would let anyone send emails, so set a password before going live. `/api/tick` always needs `CRON_SECRET`.

**Classifier provider.** Set `GEMINI_API_KEY` to call the Gemini API directly. Alternatively, set `OPENROUTER_API_KEY` (and optionally `OPENROUTER_MODEL`, default `google/gemini-3.7-flash`) to call Gemini through OpenRouter, restricted to Google-run providers. OpenRouter wins if both are set.

## How the guardrails are enforced

- **Fees are code, never the model.** Gemini gets only the stripped reply, campaign, deliverables and deadline. `decide()` in `rules.ts` makes every decision and re-validates the classifier output (fee must be a positive integer, low confidence counts as unclear).
- **One send gate.** `sendEmail()` re-reads the database and blocks unless: subject is one of the 4 allowed forms and matches the invite, recipient is that invite's creator/manager, recipient not opted out, campaign ACTIVE (or INVALID for the upload-failed email), invite not final except its single closing email, step limits respected, not already sent, and every ₹ amount equals the approved figure for that email type. Blocks are written to `events`.
- **Deal evidence.** CONFIRMED needs a clear yes, a non-null fee ≤ max, and the inbound message ID stored in `invites.evidence_message_id`.
- **Concurrency.** Every invite change runs in a transaction with `SELECT … FOR UPDATE`. Inbound is deduped on the provider message ID; if several replies queue up, only the latest is acted on.
- **Audit.** Every inbound email, classifier output, decision (with rule ID) and outbound or blocked email is in `events`, and visible in each invite's **Audit log** tab.

## Decisions I made where the spec was silent or contradicted itself

1. **Subjects.** The brief says every subject should start with the invite ID, but the brief itself prescribes `ESCALATION [INV-004]` and `Creator outreach summary`. I followed the spec's four allowed forms (plus `Roster upload failed`).
2. **Max fee in the decline email.** §7 rule 9 says the max only appears in the counter, but the §9 `decline_above_max` template contains `₹{max_fee}`. That email can only follow a counter (R11 needs `counter_used`), so the creator already knows the figure. The gate allows the max in `counter` and `decline_above_max` only.
3. **Low confidence before accept.** A reply with confidence < 0.7 is treated as unclear even if Gemini labelled it `accept`, so a shaky "yes" can't create a deal. Special requests and opt-outs still take priority.
4. **No-response timer.** Measured from the last email we sent. If the creator stays silent that is the reminder, exactly as specified; if they reply after the reminder and we answer, the 30 minutes restart from our answer.
5. **Extra validation.** Also rejected: blank campaign, blank creator name, non-whole-rupee fees, and `invite_id` not shaped like `INV-001` (otherwise the send gate would block every email for it).
6. **Previously opted-out creator in a new roster.** Marked DECLINED at upload with no email (logged as R4), so the summary still accounts for them.
7. **Schema additions** (no new behaviour): `invites.row_order`, `invites.evidence_message_id`, `messages.message_id_header`, `messages.received_at`, `messages.handled`, `messages.to_addresses`. Campaign-level emails use `invite_id = ''` so the idempotency key still works.
8. **Threading.** We set our own `Message-ID`, plus `In-Reply-To`/`References` pointing at the latest message in the thread (usually the creator's reply), and keep the subject identical. If Resend replaces the Message-ID, routing still works through the `reply+token@` address.

## Environment

See `.env.example`. Timer values are env vars; set `REMINDER_AFTER_MIN=1`, `NO_RESPONSE_AFTER_MIN=1`, `HARD_CUTOFF_MIN=4` for a fast live rehearsal.
