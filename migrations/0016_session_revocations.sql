-- Server-side session revocation: SHA-256 hashes of revoked geohive_session
-- cookie values (logout inserts a row; getSessionUser rejects revoked tokens
-- even before their 12h expiry). Rows expire with the cookie TTL and are
-- opportunistically pruned on each logout.
CREATE TABLE IF NOT EXISTS session_revocations (
  token_hash TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_session_revocations_expires_at
  ON session_revocations(expires_at);
