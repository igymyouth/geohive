-- Migration 0025: Member onboarding sends ledger.
-- One row per onboarding attempt from the Members Sheet Onboarding sub-view:
-- Google allowlist invites and email/password set-password invitations.
-- Templates themselves live in cms_configs (geohive.onboarding_email.<code>).
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS member_onboarding_sends (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES chapter_members(id) ON DELETE CASCADE,
  chapter_code TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  method TEXT NOT NULL CHECK (method IN ('google', 'password')),
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'failed')),
  provider_used TEXT,
  firebase_result TEXT NOT NULL DEFAULT '',
  error TEXT,
  sent_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sent_by_email TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_onboarding_sends_member
  ON member_onboarding_sends(member_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_onboarding_sends_chapter
  ON member_onboarding_sends(chapter_code, created_at DESC);
