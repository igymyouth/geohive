-- Migration 0019: Finance entry allocations — split one entry across multiple project portfolios
-- An entry keeps its primary (home) portfolio_id; when allocations exist they are the
-- authoritative split of the entry amount across portfolios and MUST sum to the entry amount
-- (enforced in the API). No allocation rows = the full amount counts against the primary portfolio.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS finance_entry_allocations (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES finance_entries(id) ON DELETE CASCADE,
  portfolio_id TEXT NOT NULL REFERENCES finance_portfolios(id) ON DELETE CASCADE,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE(entry_id, portfolio_id)
);

CREATE INDEX IF NOT EXISTS idx_finance_alloc_entry ON finance_entry_allocations(entry_id);
CREATE INDEX IF NOT EXISTS idx_finance_alloc_portfolio ON finance_entry_allocations(portfolio_id, entry_id);
