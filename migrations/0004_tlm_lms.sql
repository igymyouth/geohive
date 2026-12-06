-- Migration 0004: TLM (Teaching & Learning Materials) & Lightweight LMS
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS tlm_collections (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description_md TEXT NOT NULL DEFAULT '',
  visibility TEXT NOT NULL DEFAULT 'members' CHECK (visibility IN ('public', 'members', 'chapter', 'event_participants', 'private')),
  chapter_code TEXT,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  published INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_tlm_collections_vis ON tlm_collections(published, visibility, chapter_code, event_id);

CREATE TABLE IF NOT EXISTS tlm_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES tlm_collections(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  item_type TEXT NOT NULL DEFAULT 'markdown' CHECK (item_type IN ('markdown', 'link', 'file', 'video', 'quiz')),
  content_md TEXT NOT NULL DEFAULT '',
  resource_url TEXT NOT NULL DEFAULT '',
  quiz_json TEXT NOT NULL DEFAULT '[]',
  release_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_required INTEGER NOT NULL DEFAULT 1,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_tlm_items_col ON tlm_items(collection_id, sort_order);

CREATE TABLE IF NOT EXISTS tlm_grants (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES tlm_collections(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('role', 'chapter', 'user', 'event')),
  subject_value TEXT NOT NULL,
  min_reg_status TEXT NOT NULL DEFAULT 'confirmed' CHECK (min_reg_status IN ('confirmed', 'checked_in', 'all_active')),
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_tlm_grants_col ON tlm_grants(collection_id, subject_type, subject_value);

CREATE TABLE IF NOT EXISTS tlm_progress (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES tlm_items(id) ON DELETE CASCADE,
  actor_key TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  quiz_score INTEGER,
  completed_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(item_id, actor_key)
);

CREATE INDEX IF NOT EXISTS idx_tlm_progress_actor ON tlm_progress(actor_key);
