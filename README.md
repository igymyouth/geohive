# GeoHive (`igymyouth/geohive`)

Centralized operations hub, RBAC control centre, configuration manager, attested deployment trigger, and public event scheduling & registration portal for the **International Geoscience Youth Movement (I-GYM)**.

## Architecture ($0/month Serverless Split)

- **Hosting & API Wrappers:** Astro 7 (`output: "server"`) + React 19 islands on **Cloudflare Workers** (`@astrojs/cloudflare`)
- **Primary Database:** **Cloudflare D1** (`migrations/0001_initial.sql`) for RBAC users, centralized events, registrations/waitlists, optimistic-locked configs, attested deploy jobs, and audit logs
- **Hybrid Auth & RBAC:** Shared `igymweb` **Firebase Auth** (Google Sign-In + verified Email/Password fallback) verified via WebCrypto JWK in the Worker and mapped to D1 roles (`core_admin`, `chapter_coordinator`, `member`)
- **External Participant Access:** Zero core-account bloat — public registration protected by **Cloudflare Turnstile** with HMAC-signed personal pass links (`/events/<slug>/pass?t=...`)
- **3-Provider Transactional Emailer (`src/lib/email.ts`):** Automatic routing across **Gmail API** (`igymyouth@gmail.com`, OAuth2 `gmail.send`), **Brevo**, and **Resend**

## Local Setup

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your local secrets (including `BOOTSTRAP_ADMIN_EMAILS=you@gmail.com` for your first Core Admin login):
   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   ```
2. Install dependencies and apply D1 migrations locally:
   ```powershell
   npm install
   npm run db:migrate:local
   ```
3. Start the dev server:
   ```powershell
   npm run dev
   ```

## Production Setup (Cloudflare Workers + D1)

1. Create the D1 database and paste the returned `database_id` into `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create geohive-db
   npm run db:migrate:remote
   ```
2. Set Worker secrets:
   - `TICKET_SIGNING_SECRET` (>=32 random chars)
   - `TURNSTILE_SECRET_KEY` and `PUBLIC_TURNSTILE_SITE_KEY`
   - `BOOTSTRAP_ADMIN_EMAILS` (initial Core Admin email(s))
   - `GITHUB_TOKEN` (fine-grained PAT or GitHub App token with `Actions: write` on `igymyouth/igymweb`)
   - `FIREBASE_SERVICE_ACCOUNT` (optional GCP Service Account JSON to inspect `igymweb` Firestore `Applications` / `Chapters`)
   - Email credentials: `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `BREVO_API_KEY`, `RESEND_API_KEY`

### Gmail API Refresh Token Note
1. In Google Cloud Console (`igym-geohive`) -> **Google Auth Platform -> Audience**, set Publishing Status to **In production** *before* authorizing `igymyouth@gmail.com` for the `https://www.googleapis.com/auth/gmail.send` scope (do **not** submit for formal CASA verification). This prevents 7-day refresh token expiration.
2. Temporarily add `https://developers.google.com/oauthplayground` to **Authorized redirect URIs** on the `GeoHive Emailer` OAuth client to generate `GMAIL_REFRESH_TOKEN` via OAuth 2.0 Playground.
3. **Remove `https://developers.google.com/oauthplayground` afterward** — `grant_type=refresh_token` runs server-to-server without `redirect_uri`, and removing it prevents anyone else from reusing OAuth Playground against that Client ID. (If `igymyouth@gmail.com`'s password changes or access is revoked, temporarily re-add the Playground redirect URI for 2 minutes to mint a fresh refresh token, then remove it again.)

## Verification Commands

```bash
npm run check
npm run typecheck
npm run build
npm test
```
