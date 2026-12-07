-- Migration 0011: Custom RBAC Role Templates & Configurable Capabilities (including 'roles' permission)
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS rbac_roles (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  base_role TEXT NOT NULL DEFAULT 'member' CHECK (base_role IN ('core_admin', 'chapter_coordinator', 'member')),
  capabilities_json TEXT NOT NULL DEFAULT '{}',
  is_system INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO rbac_roles (slug, name, description, base_role, capabilities_json, is_system) VALUES
  (
    'core_admin',
    'Core Admin',
    'Global I-GYM leadership with access across all chapters, configs, deploys, finance, and RBAC roles.',
    'core_admin',
    '{"events":true,"cms":true,"tlm":true,"media":true,"configs":true,"deploys":true,"applications":true,"expenses":true,"roles":true,"profile":true}',
    1
  ),
  (
    'chapter_coordinator',
    'Chapter Coordinator',
    'Country/regional coordinator managing events, member sheet, media, and TLM scoped to their assigned chapter.',
    'chapter_coordinator',
    '{"events":true,"cms":true,"tlm":true,"media":true,"configs":false,"deploys":false,"applications":false,"expenses":true,"roles":false,"profile":true}',
    1
  ),
  (
    'member',
    'Member',
    'Correlated I-GYM chapter member with Learning Hub access and personal profile page editing.',
    'member',
    '{"events":false,"cms":false,"tlm":true,"media":false,"configs":false,"deploys":false,"applications":false,"expenses":true,"roles":false,"profile":true}',
    1
  )
ON CONFLICT(slug) DO NOTHING;

CREATE TABLE users_v2 (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member' REFERENCES rbac_roles(slug),
  chapter_code TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  firebase_uid TEXT UNIQUE,
  auth_providers TEXT NOT NULL DEFAULT '[]',
  feature_overrides_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO users_v2 (
  id, email, display_name, role, chapter_code, status,
  firebase_uid, auth_providers, feature_overrides_json, created_at, updated_at
)
SELECT
  id, email, display_name, role, chapter_code, status,
  firebase_uid, auth_providers, COALESCE(feature_overrides_json, '{}'), created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_v2 RENAME TO users;

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_chapter ON users(chapter_code);

UPDATE cms_configs
SET value_json = '{"events":true,"cms":true,"tlm":true,"media":true,"configs":true,"deploys":true,"applications":true,"expenses":true,"roles":true,"profile":true}',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE key = 'geohive.feature_toggles'
  AND json_extract(value_json, '$.roles') IS NULL;

PRAGMA foreign_keys = ON;
