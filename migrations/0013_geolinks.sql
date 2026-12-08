-- Migration 0013: GeoLinks (Linktree Profiles, Link Blog, Shortlinks & Aggregate Daily Stats)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS link_profiles (
  id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  eyebrow TEXT NOT NULL DEFAULT 'I-GYM Field Links',
  bio TEXT NOT NULL DEFAULT '',
  location_label TEXT NOT NULL DEFAULT 'Global Network',
  chapter_code TEXT,
  website_url TEXT NOT NULL DEFAULT 'https://i-gymyouth.org',
  published INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS links (
  id TEXT PRIMARY KEY,
  profile_handle TEXT NOT NULL DEFAULT 'global',
  kind TEXT NOT NULL DEFAULT 'bio' CHECK (kind IN ('bio', 'blog', 'shortlink')),
  slug TEXT,
  short_slug TEXT COLLATE NOCASE,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  body_md TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'Resources',
  tags_json TEXT NOT NULL DEFAULT '[]',
  badge TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT 'I-GYM',
  chapter_code TEXT,
  is_pinned INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  published_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_links_blog_slug
  ON links(slug)
  WHERE slug IS NOT NULL AND slug != '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_links_short_slug
  ON links(short_slug)
  WHERE short_slug IS NOT NULL AND short_slug != '';

CREATE INDEX IF NOT EXISTS idx_links_pub_profile
  ON links(published, profile_handle, kind, is_pinned DESC, sort_order ASC, published_at DESC);

CREATE TABLE IF NOT EXISTS shortlink_daily_stats (
  short_slug TEXT NOT NULL COLLATE NOCASE,
  day_utc TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (short_slug, day_utc)
);

INSERT OR IGNORE INTO link_profiles (
  id, handle, display_name, eyebrow, bio, location_label, chapter_code, website_url, published
) VALUES (
  'prof_global',
  'global',
  'I-GYM Field Links',
  'International Geoscience Youth Movement · Supported by IGEO',
  'Student-led Earth science education network founded in 2023 and launched at IESO 2024. Official links, shortlinks, and curated Geo-Dispatches.',
  'Global Network · 30+ Chapters',
  NULL,
  'https://i-gymyouth.org',
  1
);

-- Enable 'links' capability in default RBAC templates & global feature toggles
UPDATE rbac_roles
SET capabilities_json = json_set(capabilities_json, '$.links', json('true')),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE slug IN ('core_admin', 'chapter_coordinator')
  AND json_extract(capabilities_json, '$.links') IS NULL;

UPDATE rbac_roles
SET capabilities_json = json_set(capabilities_json, '$.links', json('false')),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE slug = 'member'
  AND json_extract(capabilities_json, '$.links') IS NULL;

UPDATE cms_configs
SET value_json = json_set(value_json, '$.links', json('true')),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE key = 'geohive.feature_toggles'
  AND json_extract(value_json, '$.links') IS NULL;
