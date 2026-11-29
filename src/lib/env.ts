// All configuration comes from env vars (spec §11). Read lazily so tests can override.
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const env = {
  get databaseUrl() { return process.env.DATABASE_URL || "pglite://./.pglite"; },
  get resendApiKey() { return process.env.RESEND_API_KEY || ""; },
  get resendWebhookSecret() { return process.env.RESEND_WEBHOOK_SECRET || ""; },
  get fromAddress() { return process.env.FROM_ADDRESS || "Glowleaf Collabs <collabs@example.com>"; },
  get inboundDomain() { return process.env.INBOUND_DOMAIN || "inbound.example.com"; },
  get geminiApiKey() { return process.env.GEMINI_API_KEY || ""; },
  get geminiModel() { return process.env.GEMINI_MODEL || "gemini-2.5-flash"; },
  get openRouterApiKey() { return process.env.OPENROUTER_API_KEY || ""; },
  get openRouterModel() { return process.env.OPENROUTER_MODEL || "google/gemini-3.7-flash"; },
  get uploadPassword() { return process.env.UPLOAD_PASSWORD || ""; },
  get cronSecret() { return process.env.CRON_SECRET || ""; },
  get reminderAfterMin() { return num(process.env.REMINDER_AFTER_MIN, 30); },
  get noResponseAfterMin() { return num(process.env.NO_RESPONSE_AFTER_MIN, 30); },
  get vetoMin() { return num(process.env.VETO_MIN, 5); },
  get hardCutoffMin() { return num(process.env.HARD_CUTOFF_MIN, 110); },
  get dryRun() { return (process.env.DRY_RUN || "false").toLowerCase() === "true"; },
};
