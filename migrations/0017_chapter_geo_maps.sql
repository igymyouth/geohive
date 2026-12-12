-- Migration 0017: Chapter Geo Maps (one structured map layer per chapter)
-- Draft by default (published = 0): a map only reaches the public feed and
-- igymweb country pages after an editor explicitly publishes it. Geometry is
-- stored as validated GeoJSON text (see src/lib/geo-maps.ts); the public
-- chapters feed carries only a lightweight summary, and the full geometry is
-- served by GET /api/public/chapters/<code>/geo-map.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS chapter_geo_maps (
  chapter_code TEXT PRIMARY KEY REFERENCES chapters(code) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  center_lat REAL,
  center_lng REAL,
  zoom REAL,
  attribution TEXT NOT NULL DEFAULT '',
  geojson_text TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_chapter_geo_maps_published ON chapter_geo_maps(published, chapter_code);
