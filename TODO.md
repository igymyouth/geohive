# GeoHive (`igymyouth/geohive`) — Project TODO

> Maintained at `geohive/TODO.md` alongside [igymweb/TODO.md](../igymweb/TODO.md) and governed by [AGENTS.md](./AGENTS.md) / [../AGENTS.md](../AGENTS.md).
>
> **Standing Execution Standard (Every Turn):** Always update `geohive/TODO.md`, `geohive/README.md` (when structure/routes/secrets/commands change), `../igymweb/TODO.md` (when cross-repo contracts change), `../PROJECT_CONTEXT.md`, `../EXPANSION_CONTEXT.md`, and legal/compliance coverage (`/privacy`, `/terms`, minor consent notices, broadcast opt-out & contact footers) after every turn, run verification checks before code changes, and **git-commit repo changes in `geohive/` every turn** (never committing secrets or pushing unless asked).

---

## Current State, Known Gaps & Recommended Next Steps (2026-12-10)
- **Current State:** GeoHive (`origin/main` synced 2026-12-11 @ `1f60f32` — external-URL feature `c9bd18f` + strict invariant `3262c5c` pushed and deployed via CI run `48619382919`, `migrations/0001`-`0015`, `34/34` tests passing, style lint enforced in CI) is deployed on `https://geohive.i-gymyouth.org` with Milestones 1–4, 5 (CMS prep), 6 (tests/hardening), and 7 (GeoLinks + QR Studio), plus togglable `registration_required`, mobile UI alignment, and a complete external-registration flow.
- **Known Gaps / Half-Finished Work:**
  - Migration `0015_event_external_url_required.sql` is **applied locally and to production D1** (2026-12-11, with explicit approval). Pre-flight showed production had zero `external`-mode events (3 events: 2 `open`, 1 `approval`), so the migration changed no data rows — only its own `d1_migrations` record. A full pre-migration export was taken first and post-checks confirm all event rows (mode, URL, `updated_at`) are byte-identical to the backup. The strict-API code (`3262c5c`) was pushed 2026-12-11 and deployed by CI (run `48619382919`; its migration step was a remote no-op). Live smoke checks after deploy: geohive `/api/health`, igymweb `/events`, and geolinks `/` all return `200`.
  - Signed SSR draft preview (`PREVIEW_SIGNING_SECRET`) and Cloudflare Zone Cache Purge hook are not implemented yet.
  - `igymweb` still has 4 prerendered pages (`/`, `/youth-leaders`, `/about`, `/i-gym-committee`) that need to become SSR-native (`../igymweb/TODO.md`).
  - No live-preview/WASM studio; optional and deliberately deferred.
- **Recommended Next Steps (In Order):**
  1. Implement Signed SSR Draft Preview (`PREVIEW_SIGNING_SECRET`) across `geohive` and `igymweb` (see "Signed SSR Draft Preview Mode" below).
  2. Add debounced Cloudflare Zone Cache Purge on CMS/events/links edits (`geohive/src/lib/cf-purge.ts` + CMS/events/links APIs).
  3. Complete `igymweb` Phase 1–3 SSR-native migration (`../igymweb/TODO.md`).
  4. Optional: Dedicated Chapter Geo Maps CMS Panel and GeoLinks 1-click shortlink shortcuts.

## Recently Completed (2026-12-11)
- [x] **Audit Critical C-1 fixed (local, pending commit/deploy approval):** chapter `custom_html` is now sanitized with a dependency-free allowlist sanitizer ([html-sanitize.ts](src/lib/html-sanitize.ts)) at every GeoHive write (`POST` upsert + `PATCH` in [chapters/index.ts](src/pages/api/chapters/index.ts), including re-sanitizing the existing row on unrelated PATCHes) and again in the public feed ([public/chapters.ts](src/pages/api/public/chapters.ts)). Script/style/svg/math/form/object elements, event handlers, inline styles, `javascript:`/protocol-relative/userinfo URLs, and off-origin iframes are stripped; the seeded Canada showcase markup round-trips unchanged. Covered by a new unit test (16 hostile payloads + Canada round-trip) and integration assertions (hostile PATCH stored and served sanitized). A **case-by-case JS allowlist** was added the same day: chapter-scoped entries in [html-sanitize.ts](src/lib/html-sanitize.ts) (`script-src`, `script-src-prefix`, exact-body `script-inline`, `iframe-src`, `iframe-src-prefix`), seeded with the one reviewed real case — `ca` → D3 7.9.0 on cdnjs (exact URL) — honored at write, public feed, and igymweb render, and stripped for every other chapter. `36/36` geohive tests passing.
- [x] **Audit High H-1 fixed (local, uncommitted): RBAC anti-escalation ceiling.** Non-Core-Admin actors holding only the `roles` capability could previously mint a `core_admin`-base role template and assign it to themselves (or suspend/demote admins). [rbac.ts](src/lib/rbac.ts) now exports `roleBaseRank` + `grantExceedsActor` (target base rank must not exceed the actor's, and granted capabilities — from template, `buildFullRoleCapabilities` defaults, or per-user overrides — must be a subset of the actor's effective capabilities; `expenses` is excluded because the template flag alone grants nothing without a per-portfolio grant). Enforced in [roles/index.ts](src/pages/api/roles/index.ts) PUT (create/edit, incl. templates already above the actor) + DELETE, and [users/index.ts](src/pages/api/users/index.ts) POST + PATCH (assignment ceiling on template+overrides merge, and a block on modifying users above the actor's base role). Core Admins exempt; the existing Role Steward flow (editing the `member` template, roster reads) still passes. Covered by a new unit test and six new 403 steward cases in the integration roles test. `37/37` geohive tests passing.
- [x] **Audit Highs H-2/H-3 fixed (local, uncommitted): deploy dispatch allowlisted, attested-patch workflow retired.** Investigation: igymweb's `geohive-deploy.yml` had **zero runs ever** (GitHub API), the dashboard never sends a patch, and igymweb already deploys itself on every push to `master` via `ci.yml` (`contents:read` + Wrangler) while CMS content is served live over SSR — dispatch only remains useful as an on-demand rebuild of the still-prerendered pages. So: [github.ts](src/lib/github.ts) now allowlists dispatch to `ALLOWED_DEPLOY_WORKFLOW = "ci.yml"` on `GITHUB_DEFAULT_BRANCH` only and rejects patch payloads outright (defense in depth in [deploy/index.ts](src/pages/api/deploy/index.ts) POST too, 400); the dashboard Deploys form dropped its free-text Target Workflow field; `GITHUB_DEPLOY_WORKFLOW` is now `ci.yml` in [wrangler.jsonc](wrangler.jsonc) + [.dev.vars.example](.dev.vars.example). On the igymweb side the attested patch workflow file (and its [docs/ copy](docs/igymweb-geohive-deploy.yml)) is deleted, and `ci.yml` gained a `workflow_dispatch` trigger (job/author inputs) that deploys on manual dispatch and reports completion to `/api/deploy/callback` with `jq`-built JSON — same job tracking/coalescing, no patch application, no `contents:write`. Integration tests pin the 400 rejections (retired workflow, non-default branch, patch payload).

---

## Recently Completed (2026-12-10)
- [x] **External registration URLs end-to-end:** dashboard input in [DashboardApp.tsx](src/components/DashboardApp.tsx) (shown only when mode is `external`), server-side `sanitizeExternalUrl()` validation in [validation.ts](src/lib/validation.ts) used by `POST /api/events` and `PATCH /api/events/[slug]/manage` (http(s) only, ≤500-char limit), render-time guard in [RegistrationForm.tsx](src/components/RegistrationForm.tsx), and unit + integration tests (unsafe `javascript:`/`data:` rejected, partial PATCH preserves the URL, explicit `null` clears it).
- [x] **Strict external-registration invariant:** `externalRegistrationError()` in [validation.ts](src/lib/validation.ts) now rejects any write that would leave `registration_mode = 'external'` without a URL, or with `registration_required = 0` — the mode is inert when registration is off, because every consumer checks `registration_required` first and ignores the URL (create, mode switch, clearing the URL alone, or disabling registration while external → `400`). Because the rule is state-based, unrelated partial PATCHes (publish/registration toggles) of a legacy row also fail until it is fixed — so [0015_event_external_url_required.sql](migrations/0015_event_external_url_required.sql) normalises pre-existing `external` rows without a URL to `closed` and registration-off `external` rows to `open`, the dashboard resets the mode to `open` when "Require registration" is unchecked (and its registration quick-toggle switches mode in the same PATCH), and both quick-toggle handlers show an actionable banner instead of calling the API for inconsistent rows. Covered by unit tests, strict create/update integration cases, and a migration test that proves legacy rows become `closed`/`open` while coherent `external` rows are untouched.
- [x] **Local D1 repaired:** `npm run db:migrate:local` failed with `malformed JSON: SQLITE_ERROR` because two local `rbac_roles.capabilities_json` rows (`chapter_coordinator`, `member`) had lost their double quotes to backslashes, which migration 0013's `json_extract` rejects. The two values were restored to their original JSON (capability values unchanged), after which migrations `0013`–`0015` applied cleanly locally. A pre-repair backup of the local D1 state is kept outside the repo.

---

## Tooling & CI (2026-12-10)
- [x] Added repo-local zero-dependency style/hygiene lint ([scripts/lint.mjs](scripts/lint.mjs)) with `npm run lint:style` / `npm run lint` scripts, plus `.editorconfig` + `.prettierrc.json` (2-space, double quotes, 100 cols) so formatting rules travel with the repo.
- [x] Wired `npm run lint:style` into [.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml) and the drop-in [docs/igymweb-geohive-deploy.yml](docs/igymweb-geohive-deploy.yml), ahead of `cf-typegen`/`check`/`typecheck`/`build`/`test`.

---

## Completed Foundation
- [x] Initialize Astro 7 + React 19 + `@astrojs/cloudflare` + `wrangler.jsonc` (`DB` D1 binding, `ASSETS`, `nodejs_compat`).
- [x] Match `igymweb` topographic survey-sheet design tokens and layout ([src/styles/global.css](src/styles/global.css), [Nav.astro](src/components/Nav.astro) with collapsible mobile drawer & IGEO badge, [Footer.astro](src/components/Footer.astro) single-column mobile stack, and mobile-responsive grids for Dashboard tabs, TLM Portal, Event Calendar, and CMS editors).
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
- [x] Finalize `.secrets.prod.json` values for production.
- [x] Provision remote D1 database (`geohive-db`, ID `0483e273-9cb1-407c-9936-0afee76d10d0` in APAC), update [wrangler.jsonc](wrangler.jsonc), and apply `npm run db:migrate:remote`.
- [x] Switched GeoHive Auth to dedicated `igym-geohive` Firebase project in [firebase-client.ts](src/lib/firebase-client.ts), [firebase-jwt.ts](src/lib/firebase-jwt.ts), and [wrangler.jsonc](wrangler.jsonc) (`FIREBASE_AUTH_PROJECT_ID`).
- [x] Enabled Google Sign-In and `Email/Password` fallback on `igym-geohive` Firebase Console; `geohive.i-gymyouth.org` & `geohive.geohive.workers.dev` added to **Authorized domains**.
- [x] Create Cloudflare Turnstile widget for `geohive.i-gymyouth.org` and set `PUBLIC_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`.
- [x] Configure email providers & DNS:
  - [x] Switch GCP OAuth consent screen (`igym-geohive`) to **In production**, generate `GMAIL_REFRESH_TOKEN` (`gmail.send` scope as `igymyouth@gmail.com`) via OAuth Playground, set `GMAIL_CLIENT_ID`/`GMAIL_CLIENT_SECRET`/`GMAIL_REFRESH_TOKEN`, and then remove `https://developers.google.com/oauthplayground` from Authorized redirect URIs.
  - [x] Add DKIM / SPF / DMARC TXT records for `i-gymyouth.org` in Cloudflare DNS (`resend._domainkey`, `send`, `rsend`, plus existing `brevo1._domainkey`, `brevo2._domainkey`, `spf.brevo.com`) and configure `BREVO_API_KEY` + `RESEND_API_KEY`. *(Confirm `geohive@i-gymyouth.org` sender in Brevo -> Senders, domains, IPs -> Senders if not already listed.)*
  - [x] Standardize outgoing sender to `geohive@i-gymyouth.org` (`EMAIL_PROVIDER=brevo` default: Brevo -> Resend -> Gmail) with `[GeoHive · <Category>]` subject tags (`Events`, `Events Broadcast`, `Applications`, `TLM`, `Transactional`, `Keepalive`).
  - [x] Added scheduled multi-provider keepalive (`POST /api/email/keepalive` + [.github/workflows/email-keepalive.yml](.github/workflows/email-keepalive.yml), 1st & 15th monthly cron) to ping Gmail, Brevo, and Resend to `igymyouth@gmail.com` and prevent idle API key expiration.
- [x] Pushed all 12 production secrets via `npm run secrets:push` (`BOOTSTRAP_ADMIN_EMAILS`, `TICKET_SIGNING_SECRET`, `PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `GITHUB_TOKEN`, `FIREBASE_SERVICE_ACCOUNT`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `BREVO_API_KEY`, `RESEND_API_KEY`, `DEPLOY_CALLBACK_SECRET`).
- [x] **Cloudflare Zone WAF / Bot Fight Mode:** Disabled Bot Fight Mode on `i-gymyouth.org` and verified live GitHub Action [email-keepalive.yml](.github/workflows/email-keepalive.yml) run `47711555636` returned `200 OK` (`configuredCount: 3`, `succeededCount: 3`, `failedCount: 0` across Gmail, Brevo, and Resend to `igymyouth@gmail.com`).
- [x] Added GitHub Actions CI/deploy workflow ([ci-deploy.yml](.github/workflows/ci-deploy.yml)) for `geohive`.
- [x] Initialized Git repo (`main`), bound custom domain `geohive.i-gymyouth.org` (live `/api/health` and `/api/public/events` verified `200 OK`), and added `geohive.i-gymyouth.org` & `geohive.geohive.workers.dev` to `igym-geohive` Firebase Auth **Authorized domains**.
- [x] Added `origin` remote (`igymyouth/geohive`), configured `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` repository secrets, and pushed `main` to trigger [ci-deploy.yml](.github/workflows/ci-deploy.yml).

---

## Milestone 2 — Event Scheduling, Calendar Management, Registration & Email Operations
- [x] Added full **Edit Event** mode in [DashboardApp.tsx](src/components/DashboardApp.tsx) and [manage.ts](src/pages/api/events/%5Bslug%5D/manage.ts) (title, type, chapter, markdown description, start/end, timezone, location, virtual toggle, capacity, registration mode, and togglable `registration_required` flag via [0014_event_registration_toggle.sql](migrations/0014_event_registration_toggle.sql) + 1-click Dashboard `Disable Reg` / `Enable Reg` toggle for new and existing events).
- [x] Built **Calendar Management** UI ([EventCalendar.tsx](src/components/EventCalendar.tsx)) with timezone switcher in `/events` and `/dashboard`, live `.ics` subscription feed (`GET /api/public/events.ics`), and per-event `.ics` downloads (`GET /api/events/[slug]/ics`).
- [x] Added coordinator **Registration Triage API & UI** ([registrations/[id].ts](src/pages/api/events/%5Bslug%5D/registrations/%5Bid%5D.ts)): confirm, check in, waitlist, cancel with atomic seat count sync, and resend pass emails.
- [x] Added **Event Broadcast / Reminder Emailer** ([broadcast.ts](src/pages/api/events/%5Bslug%5D/broadcast.ts)) forced through `mode="broadcast"` (`brevo` -> `resend`) to protect `igymyouth@gmail.com` from bulk limits.
- [x] Added **Week | Month** toggle in [EventCalendar.tsx](src/components/EventCalendar.tsx) alongside wrapping mobile toolbar controls, horizontal scroll wrapper, and 30s/60s `s-maxage` SWR edge caching (optional: add Cloudflare zone cache purge hook later).

---

## Milestone 3 — Applications Monitor, Members List & CMS Work (Pre-Cutover)
- [x] **Members List Management (Spreadsheet Analog vs. RBAC Roster):**
  - [x] Added D1 schema [0003_cms_chapters.sql](migrations/0003_cms_chapters.sql) (`chapters`, `chapter_members`, `outreach_items`, `past_events`, `application_triage`) and kept `chapters` schema clean via [0010_revert_chapter_custom_json.sql](migrations/0010_revert_chapter_custom_json.sql).
  - [x] Built **Global Member Sheet (`GET /api/chapters?include=members`, `/api/chapters/all/members`)**, **Chapter** column displaying full country names (with SVG flags & CSV `country` + `chapter_code` export), inline spreadsheet editing, CSV/TSV paste import, Firestore `Chapters` importer, and simple per-chapter `custom_html` in [chapters/index.ts](src/pages/api/chapters/index.ts), [members.ts](src/pages/api/chapters/%5Bcode%5D/members.ts), [public/chapters.ts](src/pages/api/public/chapters.ts), and [ChaptersPanel.tsx](src/components/ChaptersPanel.tsx) (**Members Sheet & CMS** tab).
- [x] **Applications Monitor:**
  - [x] Built **Applications Explorer** ([ApplicationsBridgePanel.tsx](src/components/ApplicationsBridgePanel.tsx) + [triage.ts](src/pages/api/igymweb/triage.ts)): filterable Firestore `Applications` list, D1-backed triage status & notes, CSV export, and 1-click **"Approve + Add"** to public chapter members.
  - [x] Added **Applications Digest Check** endpoint ([notify-new.ts](src/pages/api/igymweb/notify-new.ts)) and scheduled workflow ([applications-digest.yml](.github/workflows/applications-digest.yml)) with `GEOHIVE_CRON_TOKEN` secret configured.
- [x] **CMS Work (`igymweb` Content & Audit):**
  - [x] Built [cms/content.ts](src/pages/api/cms/content.ts), per-country showcase HTML editor in [ChaptersPanel.tsx](src/components/ChaptersPanel.tsx), JSON schema validation for known `cms_configs` keys, and [audit.ts](src/pages/api/audit.ts) Audit Log Viewer for Core Admins.
  - [x] **Normal Pages & CMS Edit Upgrade ([0007_cms_pages_members.sql](migrations/0007_cms_pages_members.sql)):**
    - [x] Added `PATCH` edit support in [cms/content.ts](src/pages/api/cms/content.ts) & [ChaptersPanel.tsx](src/components/ChaptersPanel.tsx) for existing `outreach_items` and `past_events`.
    - [x] Added `cms_pages` table, [cms/pages.ts](src/pages/api/cms/pages.ts) (optimistic locking), [NormalPagesCmsPanel.tsx](src/components/NormalPagesCmsPanel.tsx), and edge-cached `GET /api/public/pages` feed ([public/pages.ts](src/pages/api/public/pages.ts)).
  - [x] **Member Personal Pages & Roster Correlation:**
    - [x] Extended `chapter_members` with `slug`, `user_id` correlation, `institution`, `photo_url`, `bio_md`, `research_interests`, `links_json` ([members.ts](src/lib/members.ts), [chapters-sync.ts](src/lib/chapters-sync.ts)); added `GET/PUT /api/members/me` ([me.ts](src/pages/api/members/me.ts)), [MemberProfilePanel.tsx](src/components/MemberProfilePanel.tsx) in Dashboard, edge-cached `GET /api/public/members` ([public/members.ts](src/pages/api/public/members.ts)), and `/members/[slug]` ([%5Bslug%5D.astro](src/pages/members/%5Bslug%5D.astro)).
    - [x] Sync current Sheet → Firestore `Chapters` replica (`30` chapters, `112` members) into GeoHive remote D1 (`geohive-db`) via `POST /api/chapters?action=import_firestore` (`chaptersImported: 30`, `membersCreated: 112`, live `/api/public/chapters`, `/api/public/members`, and `/members/au-leo-buckle` verified `200 OK`).
  - [x] **Backblaze B2 Media & Storage Layer (`EU Central`, Private bucket, Object Lock disabled):**
    - [x] Configure B2 bucket (`geohive-media` Private, Object Lock off, CORS for `https://geohive.i-gymyouth.org` + `http://localhost:4321`), scoped `Read & Write` App Key, `B2_ENDPOINT` / `B2_BUCKET` / `B2_KEY_ID` / `B2_APP_KEY` in `.dev.vars` + `.secrets.prod.json`, and pushed via `npm run secrets:push` (16 secrets live).
    - [x] Added D1 migration [0006_media_b2.sql](migrations/0006_media_b2.sql) (`media_assets` table tracking `object_key`, `filename`, `content_type`, `bytes`, `visibility`, `uploaded_by`).
    - [x] Built WebCrypto S3 SigV4 signer ([b2.ts](src/lib/b2.ts)), shared upload/proxy helpers ([media-server.ts](src/lib/media-server.ts)), streaming/presigned upload APIs (`PUT /api/media/upload`, `POST /api/media/upload-url`, `POST /api/media/complete`, `DELETE /api/media/[id]`), and Cloudflare Edge Cache + Bandwidth Alliance proxy (`GET /api/media/public/[...key]`).
    - [x] Added browser WebP optimization (`<canvas>` in [client-media.ts](src/lib/client-media.ts)) + Media Library UI ([MediaLibraryPanel.tsx](src/components/MediaLibraryPanel.tsx)) in Dashboard (`Media & B2` tab).
- [x] **TLM Management (Teaching & Learning Materials / Lightweight LMS):**
  - [x] Migrated D1 schema [0004_tlm_lms.sql](migrations/0004_tlm_lms.sql) (`tlm_collections`, `tlm_items`, `tlm_grants`, `tlm_progress`).
  - [x] Built fine-grained TLM access resolver & quiz grader ([tlm.ts](src/lib/tlm.ts)) supporting both **GeoHive RBAC users** and **external event participants** (via `/events/[slug]/pass` token).
  - [x] Built **TLM Manager** ([TlmManagerPanel.tsx](src/components/TlmManagerPanel.tsx) + [collections/index.ts](src/pages/api/tlm/collections/index.ts)) and **TLM Reader & LMS Portal** ([TlmPortal.tsx](src/components/TlmPortal.tsx), [/learn](src/pages/learn/index.astro), [/events/[slug]/materials](src/pages/events/%5Bslug%5D/materials.astro), [progress.ts](src/pages/api/tlm/progress.ts)).
  - [x] Wired gated binary file storage for private TLM PDFs/datasets/videos in Backblaze B2 ([download.ts](src/pages/api/tlm/items/%5Bid%5D/download.ts), [TlmManagerPanel.tsx](src/components/TlmManagerPanel.tsx), [TlmPortal.tsx](src/components/TlmPortal.tsx) inline video + download, gated by RBAC + event `/pass` token + drip release, `Cache-Control: private, no-store`).
  - [x] **RBAC UI Hygiene & Navbar Refresh:**
    - [x] Updated [Nav.astro](src/components/Nav.astro) to display `"Supported by IGEO"` cleanly after the GeoHive logo on the left and keep Sign In / User pill isolated in the top-right corner.
    - [x] Enforced strict Dashboard tab gating in [DashboardApp.tsx](src/components/DashboardApp.tsx) (`Config & Flags` / `RBAC Roster` Core Admin only; `Events`, `Chapters & CMS`, `TLM Manager`, `Media & B2`, `Deploys`, `Applications` Manager only; `member` defaults to `My Personal Page`).
    - [x] **Global Surgical Feature/Tab Access Gating & Custom RBAC Roles (`migrations/0011_rbac_custom_roles.sql`):**
      - [x] Added per-user (`users.feature_overrides_json`) + global (`geohive.feature_toggles`) capability flags across `events`, `cms`, `tlm`, `media`, `configs`, `deploys`, `applications`, `expenses`, `roles`, and `profile`.
      - [x] Added customizable `rbac_roles` table & `/api/roles` API ([roles/index.ts](src/pages/api/roles/index.ts)) + **Role Templates & Permission Matrix** editor in [RbacRolesPanel.tsx](src/components/RbacRolesPanel.tsx) (**RBAC & Roles** tab), letting anyone with `roles` permission create/edit custom roles, modify all built-in role templates (`core_admin`, `chapter_coordinator`, `member`), and assign any role + chapter + surgical overrides in the user roster (with role-table edit access itself scoped by the `roles` capability).
- [x] **Expense Management, Budgeting & Surgical Portfolio RBAC (`migrations/0008_finance_portfolios.sql`):**
  - [x] **Portfolios & Linking:** Created `finance_portfolios` (global ops, chapter funds, event grant budgets, infrastructure; `parent_portfolio_id` hierarchy + `finance_portfolio_links` `linked | grant_source | co_funded`, currency, budget cap) and matching-currency parent rollups.
  - [x] **Surgical RBAC & Invisible Tab Gating:** Added `finance_portfolio_grants` (`portfolio_id`, `user_id`, scoped permission `viewer | submitter | approver | manager`); default-denies all `/api/finance/*` routes AND completely omits the **Expenses & Budgets** Dashboard tab whenever a user has no permitted portfolio or `expenses` is toggled off.
  - [x] **Recurring Bills, Event Grants & Receipts:** Tracked `finance_entries` supporting recurring organizational bills (`monthly`/`quarterly`/`annual` with next-due alerts & auto-spawn on Paid), event grant allocations/inflows, reimbursements, approval workflow (`pending`/`approved`/`paid`), budget vs actual rollups, and private Backblaze B2 receipt attachments (`/api/finance/receipt`).

---

## Legal, Privacy & Compliance
- [x] Published dedicated [privacy.astro](src/pages/privacy.astro) (`/privacy`) and [terms.astro](src/pages/terms.astro) (`/terms`) on `geohive.i-gymyouth.org` covering Firebase Auth + `HttpOnly` session cookies, event registrations & HMAC pass links, Cloudflare Turnstile, 3-provider email delivery (`geohive@i-gymyouth.org` via Brevo/Resend/Gmail), TLM quiz/progress records, correlated member personal profiles (`/members/[slug]`), and Backblaze B2 (`EU Central`) uploads; linked both in [Footer.astro](src/components/Footer.astro), [RegistrationForm.tsx](src/components/RegistrationForm.tsx), [LoginForm.tsx](src/components/LoginForm.tsx), and [pass.astro](src/pages/events/[slug]/pass.astro).
- [x] Added explicit under-16 / minor guardian consent checkbox & notice on public event registration ([RegistrationForm.tsx](src/components/RegistrationForm.tsx) + `consentAccepted` validation in [register.ts](src/pages/api/events/[slug]/register.ts)) and correlated member profile publishing ([MemberProfilePanel.tsx](src/components/MemberProfilePanel.tsx)), aligned with GDPR / DPDP / COPPA and `igymweb/src/pages/privacy.astro`.
- [x] Included organizational contact info (`International Geoscience Youth Movement (I-GYM) · Supported by IGEO · igymyouth@gmail.com`) and signed pass opt-out/cancellation links (`/events/[slug]/pass?t=...`) on `[GeoHive · Events Broadcast]` emails via [events-email.ts](src/lib/events-email.ts) and [broadcast.ts](src/pages/api/events/[slug]/broadcast.ts).

---

## Milestone 4 — GitHub Actions Build Stack & Serverless Glue
- [x] Authored drop-in workflow [docs/igymweb-geohive-deploy.yml](docs/igymweb-geohive-deploy.yml) (`workflow_dispatch` `inputs: { job_id, author_name, author_email }`, `concurrency: { group: firebase-live-deploy, cancel-in-progress: false }`, `IGYM Bot` commit attribution with `--author`, `Initiated-by:`, `GeoHive-Job:`, `[skip ci]`, `git rebase` safety, and `.github/workflows/` diff rejection).
- [x] Implemented dirty-flag build lock in D1 ([0005_deploy_glue.sql](migrations/0005_deploy_glue.sql) + [github.ts](src/lib/github.ts)) so overlapping publishes mark `dirty = 1` and coalesce into 1 automatic follow-up run.
- [x] Built runner pull & callback APIs ([deploy/job.ts](src/pages/api/deploy/job.ts) & [deploy/callback.ts](src/pages/api/deploy/callback.ts)) authenticated via `DEPLOY_CALLBACK_SECRET`.
- [x] Copied [docs/igymweb-geohive-deploy.yml](docs/igymweb-geohive-deploy.yml) to `igymyouth/igymweb/.github/workflows/geohive-deploy.yml` (`9f508cc` on `master`), synced `GEOHIVE_DEPLOY_TOKEN` secret (`DEPLOY_CALLBACK_SECRET`) in `igymyouth/igymweb`, and switched `GITHUB_DEPLOY_WORKFLOW` in [wrangler.jsonc](wrangler.jsonc) from `sheet-sync-deploy.yml` to `geohive-deploy.yml`.
- [x] **Merged GeoHive CTA into `igymweb` ([PR #20](https://github.com/igymyouth/igymweb/pull/20)):** Added `GeoHive ↗` button to `igymweb`'s top navigation bar (`Nav.astro`) and `Open GeoHive ↗` button on the home hero (`index.astro`) on `feat/geohive-cta` and merged into `master` *([PR #19](https://github.com/igymyouth/igymweb/pull/19) also merged into `master` at `fde4103`)*.

---

## Milestone 5 — `igymweb` DB-Shim & Cloudflare Hybrid SSR Cutover *(Only Once GeoHive Is Ready)*
- [x] **GeoHive M5 Schema, Public Feeds & Canada Showcase Backport ([0012_m5_cms_enrichment.sql](migrations/0012_m5_cms_enrichment.sql)):**
  - [x] Enriched `outreach_items` (optional `slug`, `chapter_code`, `kicker`, `byline_text`, `byline_name`, `lede`, `body_md`, `steps_json`, `facts_json`, `acknowledgements_json`, `afterword`, `closing`, `images_json` with B2 public URLs, `sort_order`) and `past_events` (`subtitle`, `dates_label`, `venue`, `location`, `facts_json`, `sections_json`, `aims_json`, `vision`, `sort_order`) in [cms.ts](src/lib/cms.ts), [cms/content.ts](src/pages/api/cms/content.ts), [public/chapters.ts](src/pages/api/public/chapters.ts), [CmsEventsPanel.tsx](src/components/CmsEventsPanel.tsx), and [NormalPagesCmsPanel.tsx](src/components/NormalPagesCmsPanel.tsx).
  - [x] Backported Canada's hardcoded `CHAPTER_CUSTOM_CONTENT.ca` (`Geological Sites of Canada`) into `chapters.custom_html` for `code = 'ca'` and deployed to live `geohive-db`.
  - [x] Added edge-cached public config feed (`GET /api/public/config`, [public/config.ts](src/pages/api/public/config.ts)) exposing `igymweb`-scoped `igymweb.feature_flags` and `igymweb.redirects` (`?key=` filter supported, `geohive`/`global` scopes never exposed).
- [x] **Switch `igymweb` host to `@astrojs/cloudflare` Hybrid SSR ([PR #21](https://github.com/igymyouth/igymweb/pull/21) merged, live on `https://i-gymyouth.org`):** Configured `output: "server"` + `cloudflare({ imageService: "compile" })` + `wrangler.jsonc`, kept core static routes (`/`, `/about`, `/i-gym-committee`, `/youth-leaders`, `/get-involved`, `/privacy`, `/404`, `/events/past/igym-2025`, `/events/past/igym-2026`, `/ca/photos/*`, `/_astro/*`) prerendered on `ASSETS`, rendered dynamic routes (`/[country]`, `/events`, `/members/[slug]`, `/events/past`, `/events/past/[slug]`, `/events/outreach`) per-URL on demand with `s-maxage` + `caches.default` edge caching (`src/middleware.ts`, `cf-cache-status: HIT` + `X-Edge-Cache: HIT` verified live), migrated `firebase.json` hosting headers/CSP to `public/_headers` + `src/middleware.ts` + `tests/build.test.mjs`, added `wrangler versions upload --preview-alias` PR previews to `ci.yml`, attached `i-gymyouth.org` Worker Custom Domain + `igymweb-ssr-s-maxage` Cache Rule, verified `/get-involved` live in regular browser, and retired Firebase Hosting workflows.
- [x] Replaced `igymweb`'s hardcoded `src/data/events.js`, `src/data/member-details.js`, `CHAPTER_CUSTOM_CONTENT`, and normal/member page copy with GeoHive API shims (`src/lib/geohive.ts` calling `/api/public/events`, `/api/public/chapters`, `/api/public/pages`, `/api/public/members`).
- [ ] **Dedicated Chapter Geo Maps CMS Panel *(Future, Once Geo Maps Are `igymweb` Pages Backed by GeoHive)*:**
  - *Touches:* `geohive/migrations/0015_*.sql`, `geohive/src/components/ChaptersPanel.tsx`, `geohive/src/pages/api/chapters/*`, `igymweb/src/pages/[country].astro`
  - Not every country has geo maps yet and full GeoHive-backed chapter geo maps are not built yet; once interactive country geological site atlases/maps become GeoHive-backed `igymweb` pages across chapters, add a standalone **Chapter Geo Maps** panel & schema in GeoHive Dashboard.
- [x] Generated edge `301` redirects in `igymweb` (`src/middleware.ts`) from GeoHive's `igymweb.redirects` config (`GET /api/public/config`) and allowed `https://geohive.i-gymyouth.org` in CSP (`connect-src` and `img-src`).
- [x] Retired `sheet-sync-deploy.yml` in `igymweb` and revoked the external Google Sheets (`GYM members 2026 Updated list`) Apps Script sync PAT in favor of GeoHive `Member Sheet` + `geohive-deploy.yml`.
- [ ] **Post-Cutover `igymweb` SSR-Native & GeoHive-Native Tidy-Up (Tracked in [../igymweb/TODO.md](../igymweb/TODO.md)):**
  - *Touches:* `igymweb/src/middleware.ts`, `igymweb/src/lib/geohive.ts`, `igymweb/src/pages/{index,about,youth-leaders,i-gym-committee}.astro`, `igymweb/src/pages/events/past/*`, `igymweb/src/data/outreach-local.ts`, `geohive/src/pages/api/cms/*`
  - [ ] Convert remaining GeoHive-backed prerendered pages (`/`, `/youth-leaders` with prebuilt SVG outlines, `/about`, `/i-gym-committee`) to `prerender = false`, migrate `igym-2025`/`igym-2026` + `outreach-local.ts` into GeoHive D1/B2, reorder `igymweb/src/middleware.ts` `caches.default` before config fetch, and add debounced Cloudflare Zone Cache Purge from GeoHive so CMS edits no longer depend on CI rebuilds.

---

## Milestone 6 — Hardening, End-to-End Tests & WASM Preview Stack
- [x] Added Astro security middleware ([src/middleware.ts](src/middleware.ts)) + static [public/_headers](public/_headers) with strict CSP (`challenges.cloudflare.com`, `apis.google.com`, `igym-geohive.firebaseapp.com`, `fonts.googleapis.com`, `cdn.jsdelivr.net` for 4:3 SVG flags replacing broken Windows Chromium flag emojis via [members.ts](src/lib/members.ts) & [global.css](src/styles/global.css)), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `X-Frame-Options: SAMEORIGIN`.
- [x] Added Wrangler/Workerd + local D1 HTTP integration tests ([tests/integration.test.mjs](tests/integration.test.mjs)) verifying `/api/health`, security headers/CSP, JSON & ICS feeds, atomic capacity + duplicate rejection + waitlist overflow + pass cancellation, and `401`/`302` auth enforcement.
- [x] Expanded Workerd + local D1 integration tests ([tests/integration.test.mjs](tests/integration.test.mjs)) to cover authenticated `403` coordinator role boundaries, `400` config schema validation, `409` optimistic lock conflicts, and TLM quiz auto-grading.
- [x] Added Astro/Vite CI artifact caching & doc `paths-ignore` in [ci-deploy.yml](.github/workflows/ci-deploy.yml) and [docs/igymweb-geohive-deploy.yml](docs/igymweb-geohive-deploy.yml) so image/Vite caches persist across CI runs.
- [ ] **Signed SSR Draft Preview Mode (Primary CMS Preview Path — Replaces Heavy WASM for Content):**
  - *Touches:* `geohive/src/lib/preview.ts`, `geohive/src/pages/api/cms/*`, `geohive/src/components/NormalPagesCmsPanel.tsx`, `igymweb/src/middleware.ts`, `igymweb/src/lib/geohive.ts`
  - [ ] Mint short-lived HMAC-signed preview tokens in GeoHive (`PREVIEW_SIGNING_SECRET`) so editors can preview unpublished D1/CMS drafts directly on `igymweb`'s SSR Worker (`Cache-Control: private, no-store`, invalid tokens ignored so rate limits are protected), paired with client-side React typing previews (`0` SSR calls).
- [ ] **WASM Live Preview Stack (Optional Code/Theme Studio Only):**
  - *Touches:* `igymweb/astro.config.mjs`, `geohive/src/components/DashboardApp.tsx`, `geohive/src/pages/api/deploy/*`
  - [ ] Add `ASTRO_PREVIEW_MODE=1` support in `igymweb` (`vite.build.cssMinify: false` to bypass native-only `lightningcss`, `passthroughImageService()` to skip `sharp` WASM).
  - [ ] Set up browser WASM runner (`@webcontainer/api` or OSS Node/WASI-threads shim) with `COOP`/`COEP` headers (and vendored fonts/SVGs for iOS Safari `require-corp` compatibility).
  - [ ] Pack `< 25 MiB` `node_modules` + `.vite` pre-warmed snapshot chunks for zero-egress static hosting on Cloudflare.
  - [ ] Build split-screen editor + `#diff=` URL-hash (`fflate`) / D1 diff sharing with `baseCommitSha` 3-way merge conflict checking and handoff into Milestone 4's deploy job pipeline.

---

## Milestone 7 — GeoLinks Hub (`geolinks`: Linktree, Link Blog, Shortlinks & QR Generation)
> Pairs with the standalone [geolinks](../geolinks/README.md) Worker (`links.i-gymyouth.org`, [geolinks/TODO.md](../geolinks/TODO.md)) styled in I-GYM's topographic survey-sheet design system.

- [x] **D1 Links, Profiles & Aggregate Shortlink Counters ([0013_geolinks.sql](migrations/0013_geolinks.sql)):**
  - [x] Create `link_profiles` (`id`, `handle` unique e.g. `global`, `ca`, `in`, `display_name`, `eyebrow`, `bio`, `location_label`, `chapter_code`, `website_url`, `published`, `updated_at`).
  - [x] Create `links` (`id`, `profile_handle`, `kind` `'bio' | 'blog' | 'shortlink'`, `slug` unique blog permalink, `short_slug` unique case-insensitive short code, `title`, `url`, `summary`, `body_md`, `category`, `tags_json`, `badge`, `author_name`, `chapter_code`, `is_pinned`, `published`, `published_at`, `expires_at`, `sort_order`, `click_count`, `created_by`, `created_at`, `updated_at`).
  - [x] Create `shortlink_daily_stats` (`short_slug`, `day_utc`, `clicks`) for privacy-preserving aggregate daily counts (no visitor IPs, cookies, or PII).
- [x] **RBAC Capability & Dashboard Links / Shortlinks Manager ([LinksPanel.tsx](src/components/LinksPanel.tsx)):**
  - [x] Add `links` capability key to [src/lib/rbac.ts](src/lib/rbac.ts), [src/lib/types.ts](src/lib/types.ts), and `rbac_roles` defaults (`core_admin` global, `chapter_coordinator` scoped to own `chapter_code`).
  - [x] Build authenticated CRUD APIs ([/api/links](src/pages/api/links/index.ts), [/api/links/profiles](src/pages/api/links/profiles.ts)) with `https:`/`http:`/`/` URL validation and audit logging ([src/lib/audit.ts](src/lib/audit.ts)).
  - [x] Build **GeoLinks & QR** Dashboard tab ([DashboardApp.tsx](src/components/DashboardApp.tsx)) supporting Linktree card reordering/pinning, Link Blog dispatch authoring (`body_md` + tags), and chapter board profiles (`/c/<handle>`).
- [x] **Shortlink Minting, Validation & Safe Resolution:**
  - [x] Enforce strict shortlink slug rules (`^[a-z0-9][a-z0-9_-]{0,63}$`, reserved path blocklist `api`, `blog`, `c`, `s`, `qr`, `privacy`, `login`, `dashboard`), auto-generated 6-char readable random slug generator, optional `expires_at`, and UTM preset builder.
  - [x] Expose edge-cached public feeds:
    - [x] `GET /api/public/links` ([public/links/index.ts](src/pages/api/public/links/index.ts)) (`?profile=`, `?kind=`, `?tag=`, `?q=`, `s-maxage=120, stale-while-revalidate=300`, `Access-Control-Allow-Origin: *`).
    - [x] `GET /api/public/links/resolve?slug=<short_slug>` ([public/links/resolve.ts](src/pages/api/public/links/resolve.ts)) (`404` when missing/expired, `s-maxage=300`).
    - [x] `POST /api/public/links/hit` ([public/links/hit.ts](src/pages/api/public/links/hit.ts)) for lightweight aggregate click increments (`links.click_count` + `shortlink_daily_stats`).
- [x] **QR Code Generation & Print/Poster Export (Links, Shortlinks & Profiles):**
  - [x] Build a shared pure-JS/TS QR module ([src/lib/qr.ts](src/lib/qr.ts) using `qrcode/lib/browser.js`) so GeoHive generates deterministic SVG QR codes with zero external QR APIs.
  - [x] Add inline **QR Studio & Poster Exporter** in [LinksPanel.tsx](src/components/LinksPanel.tsx) (`GET /api/links/[id]/qr.svg` supporting `survey` and `mono` themes, `.svg` and high-DPI `.png` downloads).
- [x] **Legal Sync & Tests:**
  - [x] Updated [src/pages/privacy.astro](src/pages/privacy.astro) and [src/pages/terms.astro](src/pages/terms.astro) for GeoLinks link publishing, shortlink redirects, and aggregate click counters.
  - [x] Expanded [tests/core.test.mjs](tests/core.test.mjs) and [tests/integration.test.mjs](tests/integration.test.mjs) for shortlink slug validation, reserved slug rejection, open-redirect URL blocking, QR SVG generation, coordinator chapter scoping, and `/api/public/links*` feeds.
- [ ] **Optional Post-Deploy GeoLinks Polish:**
  - *Touches:* `geohive/src/pages/api/links/*`, `geohive/src/components/LinksPanel.tsx`, `geohive/src/components/DashboardApp.tsx`, `geohive/src/components/CmsEventsPanel.tsx`
  - [ ] Add debounced Cloudflare Zone Cache Purge for `links.i-gymyouth.org` and `/api/public/links*` on link edits, plus 1-click **"Create Shortlink & QR"** shortcuts inside Events/Outreach/TLM panels.
