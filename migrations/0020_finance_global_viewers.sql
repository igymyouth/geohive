-- Migration 0020: Global finance viewers — read-only visibility across ALL active portfolios
-- Granted/revoked by Core Admins only. A global viewer can read every active portfolio,
-- entry and people list (viewer permission everywhere) but cannot submit, approve, pay,
-- attach receipts, or administer portfolios — those gates still require per-portfolio grants.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS finance_global_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'viewer' CHECK (permission IN ('viewer')),
  expires_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(user_id)
);

CREATE INDEX IF NOT EXISTS idx_finance_global_grants_user ON finance_global_grants(user_id);
