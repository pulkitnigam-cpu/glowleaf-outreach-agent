-- Glowleaf Creator Outreach Agent — schema (spec §4)
-- Idempotent: safe to run more than once.
-- Additions beyond §4 (implementation detail, no new behaviour):
--   invites.row_order            keeps file order for the summary
--   invites.evidence_message_id  inbound message that proves a CONFIRMED deal (§5 fee rules)
--   messages.message_id_header   RFC Message-ID, used for In-Reply-To / References threading
--   messages.received_at         provider timestamp, used for "act on the latest reply only"
--   messages.handled             whether an inbound message has been processed
--   messages.to_addresses        recipients, for audit
-- Campaign-level emails (summary, upload failed) use invite_id = '' so the idempotency key still works.

create table if not exists campaigns (
  id uuid primary key default gen_random_uuid(),
  file_name text,
  uploaded_at timestamptz not null default now(),
  status text not null check (status in ('INVALID','ACTIVE','DONE')),
  manager_emails text[] not null default '{}',
  summary_sent boolean not null default false
);

create table if not exists creators (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  creator_id text not null,
  name text not null,
  email text not null,
  niche text,
  standard_fee int not null,
  max_fee int not null,
  primary key (campaign_id, creator_id)
);

create table if not exists opt_outs (
  email text primary key,
  created_at timestamptz not null default now()
);

create table if not exists invites (
  campaign_id uuid not null references campaigns(id) on delete cascade,
  invite_id text not null,
  creator_id text not null,
  campaign_name text not null,
  deliverables text not null,
  post_deadline date not null,
  manager_email text not null,
  reply_token text not null unique,
  state text not null check (state in ('OFFERED','AWAITING_CONFIRM','COUNTERED','CLARIFYING','REMINDED','CONFIRMED','DECLINED','ESCALATED','NO_RESPONSE')),
  last_offer int,
  final_fee int,
  counter_used boolean not null default false,
  clarify_used boolean not null default false,
  reminder_used boolean not null default false,
  last_outbound_at timestamptz,
  last_thread_message_id text,
  escalation_reason text,
  evidence_message_id text,
  row_order int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (campaign_id, invite_id)
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null,
  invite_id text not null default '',
  direction text not null check (direction in ('in','out')),
  email_type text not null,
  round int not null default 1,
  provider_message_id text unique,
  message_id_header text,
  to_addresses text[],
  subject text,
  body text,
  received_at timestamptz,
  handled boolean not null default false,
  created_at timestamptz not null default now(),
  unique (campaign_id, invite_id, email_type, round)
);

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid,
  invite_id text,
  kind text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists events_campaign_idx on events (campaign_id, created_at);
create index if not exists messages_campaign_idx on messages (campaign_id, invite_id, created_at);
create index if not exists messages_header_idx on messages (message_id_header);

-- ---- Human-in-the-loop additions ----
-- Who did it: 'system' (the agent) or 'manager' (a dashboard action).
alter table events add column if not exists actor text not null default 'system';

-- Veto queue: every creator email waits here for VETO_MIN minutes. The manager can edit the
-- wording, cancel it, or send it now. The send gate runs when it is queued and again on release.
-- snapshot = the invite's fields before the decision that queued it, so a cancel can undo that decision.
create table if not exists outbox (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  invite_id text not null,
  email_type text not null,
  to_addresses text[] not null,
  subject text not null,
  body text not null,
  status text not null default 'PENDING' check (status in ('PENDING','SENT','CANCELLED','BLOCKED','FAILED')),
  send_after timestamptz not null,
  snapshot jsonb,
  edited boolean not null default false,
  status_note text,
  created_at timestamptz not null default now(),
  released_at timestamptz
);
create index if not exists outbox_due_idx on outbox (status, send_after);
create index if not exists outbox_invite_idx on outbox (campaign_id, invite_id, status);

-- Events written in one transaction keep their real order (now() is fixed per transaction).
alter table events alter column created_at set default clock_timestamp();

-- ---- Gmail (OAuth) as the email provider ----
-- The connected Gmail account's refresh token. One row per provider.
create table if not exists oauth_tokens (
  provider text primary key,
  email text not null,
  refresh_token text not null,
  scope text,
  updated_at timestamptz not null default now()
);
-- Inbox messages already looked at by the poller, so each is processed once.
create table if not exists gmail_seen (
  id text primary key,
  seen_at timestamptz not null default now()
);
-- Gmail thread of each invite, so all its emails stay in one conversation.
alter table invites add column if not exists provider_thread_id text;

-- Throttle for the backup timer (the dashboard triggers the timer at most once a minute).
create table if not exists app_state (
  key text primary key,
  at timestamptz not null
);
