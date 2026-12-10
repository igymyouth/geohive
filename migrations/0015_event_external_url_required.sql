-- Migration 0015: Keep external registration events coherent
--
-- Two kinds of incoherent legacy rows exist:
--   1. `registration_mode = 'external'` with no target URL — the public pages claim
--      "registration is hosted externally" but render no button.
--   2. `registration_mode = 'external'` with `registration_required = 0` — every consumer
--      short-circuits on `registration_required` and ignores the URL entirely, so the mode
--      is inert and misleading.
--
-- The API now rejects any write that would store either combination (see
-- `externalRegistrationError()` in `src/lib/validation.ts`). Normalise pre-existing rows so
-- the invariant holds before the stricter API ships. `closed` is the conservative fallback for
-- URL-less rows (it never silently opens internal D1 registration the way `open` would);
-- registration-off rows become `open`, matching the dashboard's checkbox behaviour and the
-- fact that the mode is already inert when registration is disabled.

UPDATE events
SET registration_mode = 'closed',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE registration_mode = 'external'
  AND (external_url IS NULL OR TRIM(external_url) = '');

UPDATE events
SET registration_mode = 'open',
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE registration_mode = 'external'
  AND registration_required = 0;
