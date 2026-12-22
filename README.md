# GeoHive (`igymyouth/geohive`)

Centralized operations hub, RBAC control centre, configuration & CMS manager, Backblaze B2 media library, TLM/LMS portal, deployment dispatch trigger, and public event scheduling & registration system for the **International Geoscience Youth Movement (I-GYM)**.

- **Live Hub:** `https://geohive.i-gymyouth.org`
- **Public Feeds:** `/api/public/events`, `/api/public/events.ics`, `/api/public/chapters`, `/api/public/members`, `/api/public/pages`, `/api/public/config`, `/api/public/links`, `/api/public/links/resolve` ([geolinks](../geolinks/README.md)), `/api/public/geo-map` (all published chapter geo maps merged) + `/api/public/chapters/<code>/geo-map` (one chapter's geometry)
- **Public Portals & Legal:** `/events`, `/learn`, `/members/<slug>`, `/privacy`, `/terms`

## Architecture ($0/month Serverless Split)

- **Hosting & API Wrappers:** Astro 7 (`output: "server"`) + React 19 islands on **Cloudflare Workers** (`@astrojs/cloudflare`)
- **Primary Database:** **Cloudflare D1** (`migrations/0001_initial.sql` through `0025_member_onboarding.sql`) for dynamic RBAC role templates (`rbac_roles`), users, surgical feature toggles, centralized events & waitlists, optimistic-locked CMS pages & configs, spreadsheet-style Member Sheet & rich outreach/past-event/chapter profiles (incl. Canada's `Geological Sites of Canada` `custom_html`, allowlist-sanitized at write and in the public feed by `src/lib/html-sanitize.ts` with chapter-scoped case-by-case JS/iframe exceptions in `CUSTOM_HTML_ALLOWLIST`), GeoLinks (`link_profiles`, `links`, `shortlink_daily_stats` + SVG QR Studio), TLM/LMS modules, media metadata, linked finance portfolios, recurring bills, entry people (responsible assignee / executor / beneficiary), entry allocations split across projects & read-only global finance viewers, the Email Oracle approval outbox (`email_outbox`), publish-state deploy locks, and audit logs
- **Hybrid Auth & RBAC:** Dedicated **`igym-geohive`** Firebase Auth (Google Sign-In + Email/Password fallback) verified via WebCrypto JWK in the Worker and mapped to customizable `rbac_roles` (`core_admin`, `chapter_coordinator`, `member`, seeded global `media_admin`, plus custom roles), per-user feature capabilities (`events`, `cms`, `tlm`, `media`, `configs`, `deploys`, `applications`, `expenses`, `roles`, `email`, `profile`, `links`), and portfolio grants with signed `HttpOnly` `geohive_session` cookies; non-Core-Admin role editors (`roles` capability only) are capped by `grantExceedsActor()` in [src/lib/rbac.ts](src/lib/rbac.ts) — base-role rank plus capability subset — across role create/edit/delete and user create/update (including feature overrides), so delegated `roles` access cannot mint or assign a `core_admin` role or modify higher-ranked users
- **Youth Leader Pages & Outreach Planner (`src/lib/leaders.ts`, migration `0023`):** members linked to a chapter record edit their page in **My Personal Page** (self-service portrait upload `POST /api/members/me/photo`, JPEG/PNG/WebP ≤ 2 MB → public B2 + `media_assets`), including proposing a new public name (`fullName` in the pending edit, 2–120 chars); for a linked pair the login `users.display_name` is write-through synced to the directory name (rename, link, auto-correlation, and admin login-name edits all keep one person, one name); edits by plain members are held in `chapter_members.pending_json` until a chapter coordinator / core admin approves or returns them with a note in **Leader Reviews** (`GET/POST /api/members/reviews`), while coordinators/admins still publish their own page directly. Coordinators link or invite accounts per member (**Link account** in the Members Sheet → `POST /api/chapters/[code]/members/link`) and can detach a record again (**Unlink account** → `POST /api/chapters/[code]/members/unlink`, same own-chapter gate; only the link is cleared — the account and the published page are untouched — and Link account reappears for re-linking, e.g. after an email change). **My Outreach** (`/api/outreach-plans`, `/api/outreach-plans/[id]`, `.../photos`, `.../review`) runs plan → submit → coordinator approve / request changes → report + up to 8 photos → one-click publish as a credited `outreach_items` story (`leader_member_id`). Public feeds: `GET /api/public/members?slug=` adds `member.outreach {upcoming, stories}`; `GET /api/public/chapters` adds `upcomingOutreach` (title, date, town and leader only) and `leader_slug`/`leader_name` on outreach items.
- **The I-GYM coordinator (`isLeadCoordinator`, `hasAllChapterScope`, `coversChapter` in `src/lib/rbac.ts`):** a `chapter_coordinator` with **no chapter** is the I-GYM coordinator, who leads the organisation: `getEffectiveBaseRole` treats them as `core_admin`, so they have every power (all chapters, People & roles, settings, deploys, email approval), and the one-chapter coordinator role template is not applied to them. Screens call them "I-GYM Coordinator"; Core Admins are presented as the technical team. Coordinators with a chapter keep one-chapter access. Create one in People & roles by leaving the chapter blank. Access-request emails go to that chapter's coordinators plus the I-GYM coordinator.
- **Dashboard Overview (`src/lib/overview.ts`, `src/components/OverviewPanel.tsx`):** every signed-in person lands on **Overview**: clickable number tiles (waiting for review, upcoming events, my outreach, emails to approve), a **Needs your attention** list (access requests, page edits, plans to approve, reports to publish, returned plans, approved outreach coming up or needing a report) and role-filtered shortcuts, built only from existing APIs. The sidebar has line icons (`TabIcon.tsx`) and a count badge on Reviews.
- **Plain-language help (`src/lib/guides.ts`, `src/lib/friendly-messages.ts`, `src/pages/help.astro`):** a per-role **Start here** guide on `/dashboard` (hideable; remembered in localStorage), a **How this works** list under every section (`TAB_META[*].steps`), a public **`/help`** page (sign-in & access, leaders, coordinators, admins, roles table, common problems), and dashboard error banners translated to everyday words (API messages unchanged). Dashboard tab names are plain words (e.g. Reviews, Chapter & members, People & roles, Emails to approve); tab keys/hash links are unchanged.
- **Request Access (`src/lib/access-requests.ts`, migration `0024`):** GeoHive stays roster-only, but a verified Firebase sign-in that is not on the roster now gets `403 { canRequestAccess: true }` from `POST /api/auth/session` (only that caller, who has proven the email, learns this) and the login page shows a **Request access** form (name, chapter, "which one is you?" from unclaimed published members via `GET /api/access-requests/options`, note). `POST /api/access-requests` (fresh ID token required; one open request per email) stores it and emails the chapter's coordinators. Coordinators / core admins review in **Leader Reviews** (`GET /api/access-requests`, `POST /api/access-requests/[id]` approve / decline): approval creates a basic `member` account (status `invited`, Firebase UID pinned to the requester) linked to the chosen record — or a new **unpublished** record — and emails the sign-in link. Never grants more than `member`.
- **Member Onboarding (`src/lib/onboarding.ts`, `src/lib/onboarding-server.ts`, `src/lib/firebase-auth-rest.ts`, migration `0025`):** the **Onboarding** sub-view in Members Sheet & CMS lists a chapter's not-yet-linked members (`GET /api/onboarding`, cms capability + own-chapter gate, mirroring Link account) with sheet-contact emails, account/last-sent status, inline email entry and per-row method choice. All-chapter-scope users (Core Admins / I-GYM-wide coordinator) also get a **Global — all chapters** option in the same dropdown (`?chapter=global`, server-gated to `hasAllChapterScope`); each person is still sent under their own chapter and that chapter's resolved template. `POST /api/onboarding/send` (≤50/request) creates/links a basic `member` account and emails the person at once: **Google** addresses (auto-detected @gmail.com/@googlemail.com and re-suggested on every inline email edit, overrideable per row) are allowlist-only; **email/password** addresses get a Firebase Auth user created server-side via the Identity Toolkit REST API (public web key; the igymweb-project service account cannot administer igym-geohive) plus Firebase password-reset + verification emails — no password is ever generated, emailed, or stored, and new UIDs are pinned to the roster row. Templates are plain text with `{{name}}`, `{{firstName}}`, `{{email}}`, `{{chapterName}}`, `{{chapterCode}}`, `{{roleTitle}}`, `{{role}}`, `{{loginUrl}}`, `{{publicPageUrl}}`, `{{senderName}}`, `{{senderEmail}}` placeholders: one Core-Admin-editable **global** template (`cms_configs` `geohive.onboarding_email`, `PUT /api/onboarding/global`) with optional per-chapter overrides (`geohive.onboarding_email.<code>`) resolved per variant chapter -> global -> built-in default. Every attempt is ledgered in `member_onboarding_sends` and audited (`chapter_member.onboarded`); mail rides the transactional `invites` outbox category. Production note (verified 2026-12-21): 116 directory members but only 1 sheet contact holds an email — the Firestore import never carried emails, so coordinators fill addresses in the onboarding list.
- **Dashboard UI:** styled like i-gymyouth.org — a grouped sheet-index sidebar (`src/lib/dashboard-tabs.ts` `TAB_META`) and per-section headers; each section has a deep link (`/dashboard#<tab>`, e.g. `#reviews`, `#outreach`, `#profile`).
- **External Participant Access:** Zero core-account bloat — public registration protected by **Cloudflare Turnstile** and under-16 / privacy consent acknowledgement, with HMAC-signed personal pass links (`/events/<slug>/pass?t=...` & `/events/<slug>/materials?t=...`) and one-click registration cancellation / broadcast opt-out
- **Media, Gated TLM & Private Receipt Storage:** **Backblaze B2** (`EU Central`, Private bucket, Object Lock off) via WebCrypto AWS SigV4 ([src/lib/b2.ts](src/lib/b2.ts)), browser-side WebP conversion ([client-media.ts](src/lib/client-media.ts)), Cloudflare Edge Cache + Bandwidth Alliance (`GET /api/media/public/...`), and RBAC/pass-gated streaming (`GET /api/tlm/items/[id]/download`, `GET /api/finance/receipt`)
- **3-Provider Emailer + Email Oracle (`src/lib/email.ts`, `src/lib/email-outbox.ts`):** Sends from **`geohive@i-gymyouth.org`** (`EMAIL_PROVIDER=brevo` default: **Brevo → Resend → Gmail API**) with automatic `[GeoHive · <Category>]` subject tags (`Events`, `Events Broadcast`, `Applications`, `TLM`, `Transactional`, `Invites`, `Keepalive`) and a bi-monthly keepalive workflow ([email-keepalive.yml](.github/workflows/email-keepalive.yml)). Human-authored event/broadcast/coordinator mail requires the `email` capability (default: Core Admins only; granted per-user/per-role in RBAC & Roles), is queued in the `email_outbox` D1 table, pings `igymyouth@gmail.com` transactionally, and is only sent after a Core Admin approves it in the Core-Admin-only **Email Oracle** dashboard tab (`/api/email/outbox*`; broadcasts approve whole-campaign). Automatic system mail (registration confirmations, TLM, digests, keepalive, roster invites) sends immediately and is ledger-recorded in the same outbox. Roster invites and role changes email the member the login link + role via `src/lib/invite-email.ts` — toggleable per invite/per role-change via `sendEmailNotification` (default on) in the RBAC & Roles panel and `POST`/`PATCH` `/api/users`

## Demo accounts (local and shareable)

**Shareable demo:** https://geohive-demo.geohive.workers.dev/demo, a separate Worker (`geohive-demo`) with its own D1 database (`geohive-demo-db`) and sample data. It never touches the live Worker, domain or database. Anyone with the link can change the sample data; **Reset sample data** on `/demo` puts it back.

**Local demo:**

```bash
npm ci
npm run demo          # builds, then serves GeoHive with sample data at http://127.0.0.1:8799/demo
npm run demo:reset    # same, but restores the sample data first
```

**Update the shareable demo** to the current branch (needs `wrangler login` with access to the I-GYM account):

```bash
CLOUDFLARE_ACCOUNT_ID=<I-GYM account id> npm run demo:deploy            # keep the demo data
CLOUDFLARE_ACCOUNT_ID=<I-GYM account id> npm run demo:deploy -- --reset # and restore the sample data
```

| Account | Role | What to try |
| --- | --- | --- |
| Asha Verma | Core Admin (technical team) | People & roles, every chapter, Emails to approve, Settings |
| Rhea Menon | I-GYM Coordinator (leads I-GYM, full access) | Reviews (access requests from two chapters, a page edit, outreach plans, a report), member sheet, events |
| Apurva Patil | Youth Leader · India | My page (edit waiting for review) and outreach in every stage |
| Kiran Das | Media Admin | Photos & files only, plus their own page |

How it works (`src/lib/demo.ts`, `src/pages/demo.astro`, `src/pages/api/demo/*`): demo mode is **off unless the Worker has `GEOHIVE_DEMO = "1"`**, and it refuses to switch on for the production hostname even then (both checked in tests; `/demo` and `/api/demo/*` are 404 on the live site). In demo mode `/demo` lists the sample accounts; `/api/demo/signin?as=<key>` loads the sample data on first use and sets the normal HMAC-signed `geohive_session` cookie with the demo Worker's own secret; `POST /api/demo/reset` wipes the content tables (keeping migrations, roles and configs) and reloads the sample data; `/login` redirects to `/demo`; every page shows a "Demo site" banner and is `noindex`. `scripts/demo.mjs` runs it locally (throwaway D1 in `.demo/`, config copy without the live route); `scripts/demo-deploy.mjs` creates the demo database once, writes a demo-only config (`geohive-demo`, `workers.dev`, demo D1, no cache-purge/GitHub vars) with guards that refuse to point at production, applies migrations, deploys and sets a random session secret. Photo uploads and outgoing email are off in the demo.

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

## Production Setup (Cloudflare Workers + D1 + Secrets)

1. Provision D1 (`geohive-db` in `wrangler.jsonc`) and apply migrations (`ci-deploy.yml` runs this automatically on push to `main`):
   ```bash
   npm run db:migrate:remote
   ```
2. Copy `.secrets.prod.example.json` to `.secrets.prod.json`, fill production values, and push non-empty keys in bulk:
   ```bash
   npm run secrets:push
   ```
   Included secrets (22 total): `BOOTSTRAP_ADMIN_EMAILS`, `TICKET_SIGNING_SECRET`, `PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `GITHUB_TOKEN`, `DEPLOY_CALLBACK_SECRET`, `KEEPALIVE_TOKEN`, `NOTIFY_TOKEN`, `CHAPTER_IMPORT_TOKEN`, `CF_PURGE_API_TOKEN`, `ENVIRONMENT` (`production` marker gating the Turnstile test-key denylist), `PREVIEW_SIGNING_SECRET` (must match the igymweb Worker's `PREVIEW_SIGNING_SECRET` for signed draft previews), `FIREBASE_SERVICE_ACCOUNT`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `BREVO_API_KEY`, `RESEND_API_KEY`, `B2_ENDPOINT`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APP_KEY`. Machine callers use scoped tokens only (`KEEPALIVE_TOKEN` ← GitHub `GEOHIVE_CRON_TOKEN`, `NOTIFY_TOKEN` ← GitHub `GEOHIVE_NOTIFY_TOKEN`, `DEPLOY_CALLBACK_SECRET` ← igymweb GitHub `GEOHIVE_DEPLOY_TOKEN`, `CHAPTER_IMPORT_TOKEN` for the Firestore-import runner path); there is no legacy shared-secret fallback.
3. Import/sync student chapters & members from Firestore `Chapters`:
   - In Dashboard → **Chapters & CMS** → **Import from igymweb Firestore**, or `POST /api/chapters?action=import_firestore` (Core Admin or `CHAPTER_IMPORT_TOKEN` bearer token).

### Gmail API Refresh Token Note
1. In Google Cloud Console (`igym-geohive`) -> **Google Auth Platform -> Audience**, set Publishing Status to **In production** *before* authorizing `igymyouth@gmail.com` for the `https://www.googleapis.com/auth/gmail.send` scope (do **not** submit for formal CASA verification). This prevents 7-day refresh token expiration.
2. Temporarily add `https://developers.google.com/oauthplayground` to **Authorized redirect URIs** on the `GeoHive Emailer` OAuth client to generate `GMAIL_REFRESH_TOKEN` via OAuth 2.0 Playground.
3. **Remove `https://developers.google.com/oauthplayground` afterward** — `grant_type=refresh_token` runs server-to-server without `redirect_uri`, and removing it prevents anyone else from reusing OAuth Playground against that Client ID. (If `igymyouth@gmail.com`'s password changes or access is revoked, temporarily re-add the Playground redirect URI for 2 minutes to mint a fresh refresh token, then remove it again.)

## Verification Commands

```bash
npm run lint:style   # Zero-dependency style/hygiene lint (scripts/lint.mjs)
npm run cf-typegen
npm run check
npm run typecheck
npm run build
npm test
```

CI ([.github/workflows/ci-deploy.yml](.github/workflows/ci-deploy.yml)) runs `npm run lint:style`, `cf-typegen`, `check`, `typecheck`, `build`, and `test` on every push and pull request.

## Execution & Documentation Standards

Governed by [AGENTS.md](AGENTS.md) and [TODO.md](TODO.md): every work turn must update `TODO.md`, `README.md` (when routes, migrations, secrets, or commands change), parent `PROJECT_CONTEXT.md` & `EXPANSION_CONTEXT.md`, and `/privacy` + `/terms` (when data/consent flows change), verify checks on code changes, and commit repository changes before finishing (never committing `.dev.vars` or `.secrets.prod.json`).
