-- Migration 0023: youth leader personal pages with coordinator review, and
-- an outreach planner (plan -> approval -> report -> published story).

-- Personal page edits by members who cannot approve them wait here (JSON of
-- the proposed public fields) until a chapter coordinator or core admin
-- approves or returns them. The live columns stay public meanwhile.
ALTER TABLE chapter_members ADD COLUMN pending_json TEXT;
ALTER TABLE chapter_members ADD COLUMN pending_submitted_at TEXT;
ALTER TABLE chapter_members ADD COLUMN review_note TEXT NOT NULL DEFAULT '';

-- Published outreach stories can credit the youth leader who led them.
ALTER TABLE outreach_items ADD COLUMN leader_member_id TEXT REFERENCES chapter_members(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_outreach_items_leader ON outreach_items(leader_member_id);

CREATE TABLE IF NOT EXISTS outreach_plans (
  id TEXT PRIMARY KEY,
  chapter_code TEXT NOT NULL REFERENCES chapters(code) ON DELETE CASCADE,
  leader_member_id TEXT REFERENCES chapter_members(id) ON DELETE SET NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  starts_on TEXT NOT NULL,                       -- YYYY-MM-DD
  place TEXT NOT NULL DEFAULT '',                -- town/city: public once approved
  venue TEXT NOT NULL DEFAULT '',                -- internal only
  audience TEXT NOT NULL DEFAULT '',
  expected_reach INTEGER NOT NULL DEFAULT 0,
  goals TEXT NOT NULL DEFAULT '',
  team TEXT NOT NULL DEFAULT '',
  needs TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'changes_requested', 'approved', 'report_submitted', 'published', 'cancelled')),
  review_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TEXT,
  report_md TEXT NOT NULL DEFAULT '',
  actual_reach INTEGER NOT NULL DEFAULT 0,
  images_json TEXT NOT NULL DEFAULT '[]',
  outreach_item_id TEXT REFERENCES outreach_items(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_outreach_plans_chapter ON outreach_plans(chapter_code, status, starts_on);
CREATE INDEX IF NOT EXISTS idx_outreach_plans_leader ON outreach_plans(leader_member_id, starts_on);
