-- Migration 0014: Make event registration togglable (default 1 = required for all existing events)

ALTER TABLE events ADD COLUMN registration_required INTEGER NOT NULL DEFAULT 1;
