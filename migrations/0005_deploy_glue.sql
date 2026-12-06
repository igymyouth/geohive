-- Migration 0005: Publish State Dirty-Flag Build Lock for Attested Deploys
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS publish_state (
  target_repo TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'idle' CHECK (status IN ('idle', 'building')),
  dirty INTEGER NOT NULL DEFAULT 0,
  active_job_id TEXT REFERENCES deploy_jobs(id) ON DELETE SET NULL,
  lock_until TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT OR IGNORE INTO publish_state (target_repo, status, dirty)
VALUES ('igymyouth/igymweb', 'idle', 0);
