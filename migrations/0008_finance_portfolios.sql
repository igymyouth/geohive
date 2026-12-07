-- Migration 0008: Global Surgical Feature/Tab Gates & Finance Portfolios / Budgets / Expenses
PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN feature_overrides_json TEXT NOT NULL DEFAULT '{}';

INSERT OR IGNORE INTO cms_configs (key, scope, value_json, description, version) VALUES (
  'geohive.feature_toggles',
  'geohive',
  '{"events":true,"cms":true,"tlm":true,"media":true,"configs":true,"deploys":true,"applications":true,"expenses":true,"profile":true}',
  'Global feature and Dashboard tab kill-switches enforced on both UI and API routes.',
  1
);

CREATE TABLE IF NOT EXISTS finance_portfolios (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  portfolio_kind TEXT NOT NULL DEFAULT 'operations' CHECK (portfolio_kind IN ('operations', 'chapter', 'event_grant', 'infrastructure', 'program')),
  parent_portfolio_id TEXT REFERENCES finance_portfolios(id) ON DELETE SET NULL,
  chapter_code TEXT,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  budget_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_finance_portfolios_parent ON finance_portfolios(parent_portfolio_id, status);
CREATE INDEX IF NOT EXISTS idx_finance_portfolios_chap_ev ON finance_portfolios(chapter_code, event_id);

CREATE TABLE IF NOT EXISTS finance_portfolio_links (
  id TEXT PRIMARY KEY,
  source_portfolio_id TEXT NOT NULL REFERENCES finance_portfolios(id) ON DELETE CASCADE,
  target_portfolio_id TEXT NOT NULL REFERENCES finance_portfolios(id) ON DELETE CASCADE,
  link_type TEXT NOT NULL DEFAULT 'linked' CHECK (link_type IN ('linked', 'grant_source', 'co_funded')),
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(source_portfolio_id, target_portfolio_id)
);

CREATE TABLE IF NOT EXISTS finance_portfolio_grants (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES finance_portfolios(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (permission IN ('viewer', 'submitter', 'approver', 'manager')),
  expires_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(portfolio_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_finance_grants_user ON finance_portfolio_grants(user_id, portfolio_id);

CREATE TABLE IF NOT EXISTS finance_entries (
  id TEXT PRIMARY KEY,
  portfolio_id TEXT NOT NULL REFERENCES finance_portfolios(id) ON DELETE CASCADE,
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('recurring_bill', 'expense', 'event_grant', 'inflow', 'reimbursement')),
  title TEXT NOT NULL,
  vendor_or_source TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  is_recurring INTEGER NOT NULL DEFAULT 0,
  cadence TEXT NOT NULL DEFAULT 'none' CHECK (cadence IN ('none', 'monthly', 'quarterly', 'annual')),
  next_due_at TEXT,
  event_id TEXT REFERENCES events(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected', 'cancelled')),
  receipt_object_key TEXT,
  receipt_filename TEXT NOT NULL DEFAULT '',
  receipt_content_type TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  submitted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_finance_entries_pf ON finance_entries(portfolio_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_finance_entries_rec ON finance_entries(is_recurring, next_due_at);
