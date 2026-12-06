# GeoHive (`igymyouth/geohive`) — Project TODO

> Maintained at `geohive/TODO.md` and updated every turn as work progresses.

---

## Completed Foundation
- [x] Initialize Astro 7 + React 19 + `@astrojs/cloudflare` + `wrangler.jsonc` (`DB` D1 binding, `ASSETS`, `nodejs_compat`).
- [x] Match `igymweb` topographic survey-sheet design tokens and layout ([src/styles/global.css](src/styles/global.css), [Nav.astro](src/components/Nav.astro), [Footer.astro](src/components/Footer.astro)).
- [x] Create Cloudflare D1 schema & seed migrations ([0001_initial.sql](migrations/0001_initial.sql), [0002_seed_defaults.sql](migrations/0002_seed_defaults.sql)) and verify local migration.
- [x] Implement Hybrid Auth & RBAC ([firebase-client.ts](src/lib/firebase-client.ts), [firebase-jwt.ts](src/lib/firebase-jwt.ts), [session.ts](src/lib/session.ts), [rbac.ts](src/lib/rbac.ts)).
- [x] Implement 3-provider transactional emailer (`gmail`, `brevo`, `resend` with `auto` failover) in [src/lib/email.ts](src/lib/email.ts).
- [x] Implement Cloudflare Turnstile verification ([turnstile.ts](src/lib/turnstile.ts)) and HMAC-signed event passes ([tickets.ts](src/lib/tickets.ts)).
- [x] Implement GitHub `workflow_dispatch` attestation wrapper ([github.ts](src/lib/github.ts)) and WebCrypto Firestore REST client ([firestore.ts](src/lib/firestore.ts)).
- [x] Build public `/events`, `/events/[slug]`, `/events/[slug]/pass`, `/api/public/events`, `/login`, and `/dashboard` React shell.
- [x] Verify `npm run check`, `npm run typecheck`, `npm run build`, and `npm test` (8/8 unit tests passing).

---

## Milestone 1 — Local Bring-Up, Secrets & Cloudflare Provisioning
- [x] Configure `.dev.vars` (`BOOTSTRAP_ADMIN_EMAILS=igymyouth@gmail.com`) and verify Google Sign-In `/login` -> `/dashboard` (`core_admin`) locally under `npm run dev`.
- [x] Smoke-test `/api/health`, `/api/public/events`, `/events/<slug>`, `POST /api/events/<slug>/register`, and `/events/<slug>/pass` locally under `npm run dev`.
- [ ] Finalize `.secrets.prod.json` values for production.
- [x] Provision remote D1 database (`geohive-db`, ID `0483e273-9cb1-407c-9936-0afee76d10d0` in APAC), update [wrangler.jsonc](wrangler.jsonc), and apply `npm run db:migrate:remote`.
- [x] Switched GeoHive Auth to dedicated `igym-geohive` Firebase project in [firebase-client.ts](src/lib/firebase-client.ts), [firebase-jwt.ts](src/lib/firebase-jwt.ts), and [wrangler.jsonc](wrangler.jsonc) (`FIREBASE_AUTH_PROJECT_ID`).
- [x] Enabled Google Sign-In on `igym-geohive` Firebase Console; still pending: enable `Email/Password` fallback and add `geohive.i-gymyouth.org` to **Authorized domains** when deploying.
- [ ] Create Cloudflare Turnstile widget for `geohive.i-gymyouth.org` and set `PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`.
- [ ] Configure email providers & DNS:
  - [ ] Switch GCP OAuth consent screen to **In production**, generate `GMAIL_REFRESH_TOKEN` (`gmail.send` scope as `igymyouth@gmail.com`), and set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`.
  - [ ] Add DKIM / SPF / DMARC TXT records for `i-gymyouth.org` in Cloudflare DNS and configure `BREVO_API_KEY` + `RESEND_API_KEY`.
- [x] Deployed `geohive` Worker (`https://geohive.geohive.workers.dev`) and pushed initial production secrets (`BOOTSTRAP_ADMIN_EMAILS`, `TICKET_SIGNING_SECRET`); still remaining in `.secrets.prod.json`: Turnstile, `GITHUB_TOKEN`, `FIREBASE_SERVICE_ACCOUNT`, and email keys (`secrets:push` after filling).
- [x] Added GitHub Actions CI/deploy workflow ([ci-deploy.yml](.github/workflows/ci-deploy.yml)) for `geohive`.
- [x] Initialized Git repo (`main`), bound custom domain `geohive.i-gymyouth.org` (live `/api/health` and `/api/public/events` verified `200 OK`), and added `geohive.i-gymyouth.org` & `geohive.geohive.workers.dev` to `igym-geohive` Firebase Auth **Authorized domains**.
- [x] Added `origin` remote (`igymyouth/geohive`), configured `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` repository secrets, and pushed `main` to trigger [ci-deploy.yml](.github/workflows/ci-deploy.yml).

---

## Milestone 2 — Event Scheduling, Calendar Management, Registration & Email Operations
- [x] Added full **Edit Event** mode in [DashboardApp.tsx](src/components/DashboardApp.tsx) and [manage.ts](src/pages/api/events/%5Bslug%5D/manage.ts) (title, type, chapter, markdown description, start/end, timezone, location, virtual toggle, capacity, registration mode).
- [x] Built **Calendar Management** UI ([EventCalendar.tsx](src/components/EventCalendar.tsx)) with timezone switcher in `/events` and `/dashboard`, live `.ics` subscription feed (`GET /api/public/events.ics`), and per-event `.ics` downloads (`GET /api/events/[slug]/ics`).
- [x] Added coordinator **Registration Triage API & UI** ([registrations/[id].ts](src/pages/api/events/%5Bslug%5D/registrations/%5Bid%5D.ts)): confirm, check in, waitlist, cancel with atomic seat count sync, and resend pass emails.
- [x] Added **Event Broadcast / Reminder Emailer** ([broadcast.ts](src/pages/api/events/%5Bslug%5D/broadcast.ts)) forced through `mode="broadcast"` (`brevo` -> `resend`) to protect `igymyouth@gmail.com` from bulk limits.
- [ ] Add optional weekly calendar view & Cloudflare cache purge hook when events are published/edited (currently uses 30s/60s `s-maxage` SWR edge caching).

---

## Milestone 3 — Applications Monitor, Members List & CMS Work (Pre-Cutover)
- [x] **Members List Management (Public Directory vs. RBAC Roster):**
  - [x] Added D1 migration [0003_cms_chapters.sql](migrations/0003_cms_chapters.sql) (`chapters`, `chapter_members`, `outreach_items`, `past_events`, `application_triage`).
  - [x] Built **Chapters & Members List** APIs ([chapters/index.ts](src/pages/api/chapters/index.ts), [members.ts](src/pages/api/chapters/%5Bcode%5D/members.ts), [public/chapters.ts](src/pages/api/public/chapters.ts)), one-time Firestore `Chapters` importer, and [ChaptersPanel.tsx](src/components/ChaptersPanel.tsx).
- [x] **Applications Monitor:**
  - [x] Built **Applications Explorer** ([ApplicationsBridgePanel.tsx](src/components/ApplicationsBridgePanel.tsx) + [triage.ts](src/pages/api/igymweb/triage.ts)): filterable Firestore `Applications` list, D1-backed triage status & notes, CSV export, and 1-click **"Approve + Add"** to public chapter members.
  - [x] Added **Applications Digest Check** endpoint ([notify-new.ts](src/pages/api/igymweb/notify-new.ts)) emailing Core Admins for unseen submissions; still optional: wire a Cloudflare Worker `scheduled` Cron Trigger to run this check automatically without clicking in `/dashboard`.
- [x] **CMS Work (`igymweb` Content & Audit):**
  - [x] Built [cms/content.ts](src/pages/api/cms/content.ts) & UI in [ChaptersPanel.tsx](src/components/ChaptersPanel.tsx) for `outreach_items` and `past_events`, plus [audit.ts](src/pages/api/audit.ts) Audit Log Viewer for Core Admins.
  - [ ] Add media upload/WebP pipeline (GitHub repo commit or Backblaze B2) and per-country custom showcase HTML editor UI.
- [x] **TLM Management (Teaching & Learning Materials / Lightweight LMS):**
  - [x] Migrated D1 schema [0004_tlm_lms.sql](migrations/0004_tlm_lms.sql) (`tlm_collections`, `tlm_items`, `tlm_grants`, `tlm_progress`).
  - [x] Built fine-grained TLM access resolver & quiz grader ([tlm.ts](src/lib/tlm.ts)) supporting both **GeoHive RBAC users** and **external event participants** (via `/events/[slug]/pass` token).
  - [x] Built **TLM Manager** ([TlmManagerPanel.tsx](src/components/TlmManagerPanel.tsx) + [collections/index.ts](src/pages/api/tlm/collections/index.ts)) and **TLM Reader & LMS Portal** ([TlmPortal.tsx](src/components/TlmPortal.tsx), [/learn](src/pages/learn/index.astro), [/events/[slug]/materials](src/pages/events/%5Bslug%5D/materials.astro), [progress.ts](src/pages/api/tlm/progress.ts)).
  - [ ] Wire gated binary file storage for private TLM PDFs/datasets (Backblaze B2 + signed `/api/tlm/items/[id]/download` route) when private binaries are uploaded.

---

## Milestone 4 — GitHub Actions Build Stack & Serverless Glue
- [ ] Add `.github/workflows/geohive-deploy.yml` in `igymyouth/igymweb` accepting `workflow_dispatch` `inputs: { job_id, author_name, author_email }` with `concurrency: { group: firebase-live-deploy, cancel-in-progress: false }`.
- [ ] Implement dirty-flag build lock in D1 (`publish_state`: `status`, `dirty`, `lock_until`) so overlapping publishes coalesce into a single follow-up dispatch instead of queuing duplicate CI builds.
- [ ] Add `GET /api/deploy/job` (HMAC/token-authenticated for the GH Actions runner) and `POST /api/deploy/callback` so GH Actions fetches job payloads/diffs and reports `github_run_id`, `commit_sha`, and final `succeeded`/`failed` status back to `deploy_jobs`.
- [ ] Configure `IGYM Bot <bot@i-gymyouth.org>` commit attribution (`--author="$AUTHOR_NAME <$AUTHOR_EMAIL>"`, `Initiated-by:`, `GeoHive-Job:`, `[skip ci]`) and `git rebase` conflict protection in the workflow (rejecting diffs touching `.github/workflows/`).
- [ ] Switch `GITHUB_DEPLOY_WORKFLOW` default in `wrangler.jsonc` from `sheet-sync-deploy.yml` to `geohive-deploy.yml` once deployed on `igymweb`.

---

## Milestone 5 — `igymweb` DB-Shim Cutover *(Only Once GeoHive Is Ready)*
- [ ] Replace `igymweb`'s hardcoded `src/data/events.js`, `src/data/member-details.js`, and `CHAPTER_CUSTOM_CONTENT` with build-time/runtime GeoHive API/DB query shims.
- [ ] Generate static ISO-2 redirects in `igymweb` from GeoHive's `igymweb.redirects` config and allow `geohive.i-gymyouth.org` in `igymweb/firebase.json` CSP if client live-schedule fetch is enabled.
- [ ] Retire Google Sheets (`GYM members 2026 Updated list`) Apps Script sync & `sheet-sync-deploy.yml` after verifying parity.

---

## Milestone 6 — Hardening, End-to-End Tests & WASM Preview Stack
- [ ] Add `public/_headers` (or Astro response middleware) with strict CSP (`challenges.cloudflare.com`, `apis.google.com`, `igymweb.firebaseapp.com`, `fonts.googleapis.com`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Frame-Options: SAMEORIGIN`.
- [ ] Add integration tests using Wrangler/Miniflare local D1 covering `/api/auth/session`, atomic registration capacity & waitlist overflow, `cms_configs` `409` optimistic lock conflict, and RBAC `403` enforcement.
- [ ] **WASM Live Preview Stack (v2 Studio):**
  - [ ] Add `ASTRO_PREVIEW_MODE=1` support in `igymweb` (`vite.build.cssMinify: false` to bypass native-only `lightningcss`, `passthroughImageService()` to skip `sharp` WASM).
  - [ ] Set up browser WASM runner (`@webcontainer/api` or OSS Node/WASI-threads shim) with `COOP`/`COEP` headers (and vendored fonts/SVGs for iOS Safari `require-corp` compatibility).
  - [ ] Pack `< 25 MiB` `node_modules` + `.vite` pre-warmed snapshot chunks for zero-egress static hosting on Cloudflare.
  - [ ] Build split-screen editor + `#diff=` URL-hash (`fflate`) / D1 diff sharing with `baseCommitSha` 3-way merge conflict checking and handoff into Milestone 4's deploy job pipeline.
