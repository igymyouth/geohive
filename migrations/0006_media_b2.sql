-- Migration 0006: Backblaze B2 Media Assets & Gated TLM Binary Storage
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  visibility TEXT NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'tlm')),
  chapter_code TEXT,
  tlm_item_id TEXT REFERENCES tlm_items(id) ON DELETE SET NULL,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_media_assets_vis ON media_assets(visibility, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_chap ON media_assets(chapter_code, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_media_assets_tlm ON media_assets(tlm_item_id);
