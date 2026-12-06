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
- [ ] Add `origin` remote for existing GitHub repo, push `main`, and add `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` (`992aab34505e10004c459c3aeff14958`) repository secrets for [ci-deploy.yml](.github/workflows/ci-deploy.yml).

---

## Milestone 2 — Event Scheduling, Calendar Management, Registration & Email Operations
- [x] Added full **Edit Event** mode in [DashboardApp.tsx](src/components/DashboardApp.tsx) and [manage.ts](src/pages/api/events/%5Bslug%5D/manage.ts) (title, type, chapter, markdown description, start/end, timezone, location, virtual toggle, capacity, registration mode).
- [x] Built **Calendar Management** UI ([EventCalendar.tsx](src/components/EventCalendar.tsx)) with timezone switcher in `/events` and `/dashboard`, live `.ics` subscription feed (`GET /api/public/events.ics`), and per-event `.ics` downloads (`GET /api/events/[slug]/ics`).
- [x] Added coordinator **Registration Triage API & UI** ([registrations/[id].ts](src/pages/api/events/%5Bslug%5D/registrations/%5Bid%5D.ts)): confirm, check in, waitlist, cancel with atomic seat count sync, and resend pass emails.
- [x] Added **Event Broadcast / Reminder Emailer** ([broadcast.ts](src/pages/api/events/%5Bslug%5D/broadcast.ts)) forced through `mode="broadcast"` (`brevo` -> `resend`) to protect `igymyouth@gmail.com` from bulk limits.
- [ ] Add optional weekly calendar view & Cloudflare cache purge hook when events are published/edited (currently uses 30s/60s `s-maxage` SWR edge caching).

---

## Milestone 3 — Applications Monitor, Members List & CMS Work (Pre-Cutover)
- [ ] **Members List Management (Public Directory vs. RBAC Roster):**
  - [ ] Add D1 tables & migrations (`0003_cms_chapters.sql`) for `chapters`, `chapter_members`, `outreach_items`, `past_events`, and `application_triage` (separating public chapter member lists from GeoHive login `users`).
  - [ ] Build **Chapters & Members List** CRUD APIs and Dashboard tab (coordinators scoped to their `chapter_code`, Core Admins global), plus one-time import from `igymweb` Firestore `Chapters`, `src/data/events.js`, and `CHAPTER_CUSTOM_CONTENT`.
- [ ] **Applications Monitor:**
  - [ ] Upgrade `igymweb Bridge` into a full **Applications Explorer**: filterable list of `/get-involved` submissions from Firestore, D1-backed triage status & notes (keeping `igymweb/firestore.rules` write-only), CSV export, and 1-click **"Approve -> Add to Chapter"**.
  - [ ] Add proactive **Applications Monitor** alert/digest (Cloudflare Workers `scheduled` Cron Trigger checking Firestore `Applications` for unseen submissions and emailing Core Admins via `sendEmail()`, since Firebase Spark has no Cloud Functions).
- [ ] **CMS Work (`igymweb` Content & Media):**
  - [ ] Structured CMS editors & D1/storage backing for `igymweb` pages (`events.js`, `past` write-ups, `outreach`, `member-details.js`, `CHAPTER_CUSTOM_CONTENT` per-country showcases, `/<iso2>` visibility/draft gating, and media upload/WebP pipeline via repo commit or Backblaze B2).
  - [ ] Add **Audit Log Viewer** tab in `/dashboard` (`GET /api/audit` for `core_admin`) and JSON schema validation for known `cms_configs` keys.
- [ ] **TLM Management (Teaching & Learning Materials / Lightweight LMS):**
  - [ ] Design & migrate D1 schema (`0004_tlm_lms.sql`): `tlm_collections` (modules/resource packs), `tlm_items` (markdown lessons, links, files, quizzes, `release_at` drip timestamps), `tlm_grants` (fine-grained access rules by `role`, `chapter_code`, `user_id`, or `event_id` + required registration status like `confirmed`/`checked_in`, plus `expires_at`), and `tlm_progress` (completion & quiz scores per `user_id` or `registration_id`).
  - [ ] Build fine-grained TLM access resolver supporting both **GeoHive RBAC users** (`geohive_session`) and **external event participants** (scoped via signed `/events/[slug]/pass` ticket token without full user accounts).
  - [ ] Build **TLM Manager** in `/dashboard` (CRUD collections/modules/items, attach materials to events or chapters, configure visibility/drip/expiry grants, inspect participant & member completion progress).
  - [ ] Build **TLM Reader & LMS Portal** (`/learn` and `/events/[slug]/materials`): ordered modules, Markdown lesson view, completion tracking, lightweight auto-graded quizzes, and printable completion certificate/badge.
  - [ ] Wire gated file storage for private TLM PDFs/datasets (Backblaze B2 `10 GB` free no-card via Cloudflare Bandwidth Alliance + signed download endpoint `/api/tlm/items/[id]/download` so scoped files never leak via raw URLs, plus external link fallback).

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
