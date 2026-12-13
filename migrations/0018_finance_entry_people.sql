-- Migration 0018: Finance entry people — responsible assignee, executor, beneficiary
-- assigned_to_user_id: the user RESPONSIBLE for the spend (assignee; defaults to the submitter at create time)
-- executor_user_id:    the user who actually carried out the purchase/activity (defaults to the submitter)
-- beneficiary_user_id: the system user who benefited / was reimbursed, when they are a GeoHive user
-- beneficiary_name:    free-text beneficiary for an external person/group who is not a GeoHive user
PRAGMA foreign_keys = ON;

ALTER TABLE finance_entries ADD COLUMN assigned_to_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE finance_entries ADD COLUMN executor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE finance_entries ADD COLUMN beneficiary_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE finance_entries ADD COLUMN beneficiary_name TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_finance_entries_assigned ON finance_entries(assigned_to_user_id, portfolio_id);
CREATE INDEX IF NOT EXISTS idx_finance_entries_executor ON finance_entries(executor_user_id, portfolio_id);
CREATE INDEX IF NOT EXISTS idx_finance_entries_beneficiary ON finance_entries(beneficiary_user_id, portfolio_id);
