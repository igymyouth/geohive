-- GeoHive D1 Schema (SQLite)
-- Migration 0001: Core RBAC, Centralized Events & Registration, Config Management, Deploy Jobs, Audit Logs

PRAGMA foreign_keys = ON;

-- 1. Internal RBAC Users (Core Team, Chapter Coordinators, Members)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('core_admin', 'chapter_coordinator', 'member')),
  chapter_code TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'suspended')),
  firebase_uid TEXT UNIQUE,
  auth_providers TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_chapter ON users(chapter_code);

-- 2. Centralized Events & Schedules
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  description_md TEXT NOT NULL DEFAULT '',
  event_type TEXT NOT NULL DEFAULT 'workshop' CHECK (event_type IN ('flagship', 'workshop', 'outreach', 'webinar', 'fieldtrip')),
  chapter_code TEXT,
  location_text TEXT NOT NULL DEFAULT 'Online',
  is_virtual INTEGER NOT NULL DEFAULT 1,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  registration_mode TEXT NOT NULL DEFAULT 'open' CHECK (registration_mode IN ('open', 'approval', 'closed', 'external')),
  external_url TEXT,
  capacity INTEGER,
  registered_count INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_events_public_schedule ON events(published, starts_at);
CREATE INDEX IF NOT EXISTS idx_events_chapter ON events(chapter_code);

-- 3. External Event Registrations (No core user account required)
CREATE TABLE IF NOT EXISTS registrations (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE,
  country_or_city TEXT NOT NULL DEFAULT '',
  affiliation TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'waitlisted', 'pending', 'cancelled', 'checked_in')),
  ticket_code TEXT NOT NULL UNIQUE,
  email_delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_delivery_status IN ('pending', 'sent', 'failed')),
  email_provider_used TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(event_id, email)
);

CREATE INDEX IF NOT EXISTS idx_registrations_event ON registrations(event_id, status, created_at);

-- 4. Config Management, Feature Flags & Redirects (Optimistic Concurrency via version)
CREATE TABLE IF NOT EXISTS cms_configs (
  key TEXT PRIMARY KEY,
  scope TEXT NOT NULL DEFAULT 'global' CHECK (scope IN ('global', 'igymweb', 'geohive')),
  value_json TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 5. Attested Deployment Jobs (Bot-executed via GitHub Actions, attested to initiator)
CREATE TABLE IF NOT EXISTS deploy_jobs (
  id TEXT PRIMARY KEY,
  target_repo TEXT NOT NULL DEFAULT 'igymyouth/igymweb',
  workflow_file TEXT NOT NULL,
  target_branch TEXT NOT NULL DEFAULT 'master',
  summary TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  initiated_by_id TEXT NOT NULL REFERENCES users(id),
  initiated_by_name TEXT NOT NULL,
  initiated_by_email TEXT NOT NULL,
  initiated_by_role TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'dispatched', 'running', 'succeeded', 'failed')),
  github_run_id TEXT,
  commit_sha TEXT,
  error_message TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_deploy_jobs_created ON deploy_jobs(created_at DESC);

-- 6. Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  actor_email TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
