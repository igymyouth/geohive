-- Migration 0007: Normal Pages CMS (cms_pages) & Correlated Member Personal Profiles
PRAGMA foreign_keys = ON;

ALTER TABLE chapter_members ADD COLUMN slug TEXT;
ALTER TABLE chapter_members ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE chapter_members ADD COLUMN institution TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter_members ADD COLUMN photo_url TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter_members ADD COLUMN bio_md TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter_members ADD COLUMN research_interests TEXT NOT NULL DEFAULT '';
ALTER TABLE chapter_members ADD COLUMN links_json TEXT NOT NULL DEFAULT '{}';

CREATE UNIQUE INDEX IF NOT EXISTS idx_chapter_members_slug
  ON chapter_members(slug)
  WHERE slug IS NOT NULL AND slug != '';

CREATE INDEX IF NOT EXISTS idx_chapter_members_user ON chapter_members(user_id);

CREATE TABLE IF NOT EXISTS cms_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  eyebrow TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  body_md TEXT NOT NULL DEFAULT '',
  hero_image_url TEXT NOT NULL DEFAULT '',
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  sections_json TEXT NOT NULL DEFAULT '[]',
  published INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_cms_pages_pub ON cms_pages(published, slug);
