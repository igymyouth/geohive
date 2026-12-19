-- Migration 0024: self-service "Request access" for people not yet on the
-- GeoHive roster. A verified sign-in that is not on the roster can file one
-- request (chapter, name, optionally which chapter member record they are).
-- A chapter coordinator or core admin approves it (creating a basic member
-- account linked to that record) or declines it. Nobody gets dashboard
-- access until approved.
CREATE TABLE IF NOT EXISTS access_requests (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  firebase_uid TEXT NOT NULL,
  full_name TEXT NOT NULL,
  chapter_code TEXT NOT NULL REFERENCES chapters(code) ON DELETE CASCADE,
  member_id TEXT REFERENCES chapter_members(id) ON DELETE SET NULL, -- record they say is theirs; NULL = new to the chapter
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,           -- account created on approval
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- At most one open request per email.
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_requests_pending_email
  ON access_requests(lower(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_access_requests_chapter ON access_requests(chapter_code, status, created_at);
