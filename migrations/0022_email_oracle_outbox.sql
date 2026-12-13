-- Migration 0022: Email Oracle outbox (approval queue for human-initiated mail)
-- Human-authored event/broadcast/coordinator mail is queued here first and is
-- only sent after a Core Admin approves it in the Email Oracle panel. System
-- mail (transactional, TLM, applications digest, keepalive, roster invites)
-- is recorded here too with status sent/failed so Core Admins get one global
-- view by category. Bodies are stored because approval requires reviewing the
-- exact message that will be sent; list APIs never return the body columns.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  category TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'transactional',
  to_address TEXT NOT NULL,
  to_name TEXT,
  subject TEXT NOT NULL,
  text_body TEXT NOT NULL,
  html_body TEXT NOT NULL,
  reply_to TEXT,
  status TEXT NOT NULL DEFAULT 'queued',
  requested_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  requested_by_email TEXT,
  requested_by_name TEXT,
  approved_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by_email TEXT,
  approved_at TEXT,
  rejection_reason TEXT,
  provider_used TEXT,
  provider_message_id TEXT,
  last_error TEXT,
  related_type TEXT,
  related_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_status_created
  ON email_outbox(status, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_category_status
  ON email_outbox(category, status, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_campaign
  ON email_outbox(campaign_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_requester
  ON email_outbox(requested_by_id, created_at);
