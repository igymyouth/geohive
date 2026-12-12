# `geohive` (`igymyouth/geohive`) — Agent Execution Standards

> Quick reference for standalone checkouts. The canonical multi-repo guide is the workspace root `AGENTS.md`.

## Quick Reference
- **Purpose:** I-GYM operations backend (`https://geohive.i-gymyouth.org`) — Firebase Auth, D1, CMS, events/registrations, email, B2 media, TLM, GeoLinks API, deploy orchestration.
- **Stack:** Astro 7 (`output: "server"`) + `@astrojs/cloudflare`, React 19, TypeScript strict, Wrangler 4, Cloudflare D1, Node 24.
- **Key layout:** `migrations/` (append-only D1), `src/lib/` (helpers), `src/pages/api/` (auth + `/api/public/*`), `src/components/` (dashboard panels), `tests/` (unit + Workerd/D1 integration).
- **Commands:** `npm ci` → `npm run cf-typegen` → `npm run lint` → `npm run build` → `npm test`; local DB: `npm run db:migrate:local`; dev: `npm run dev`; Workerd preview: `npm run preview`.
- **Style:** 2 spaces, double quotes, semicolons, 100 cols. D1/records `snake_case`, JSON/TS `camelCase` (convert inside the route). `PascalCase.tsx` components, `kebab-case.ts` libs/routes.
- **Tests:** `node:test`; unit tests load TS with esbuild, integration tests boot the built Worker. `npm test` requires `npm run build` first. All checks must pass before finishing.
- **Never:** add dependencies without asking, rewrite working code for style, delete/skip tests, commit secrets, run `db:migrate:remote` / `secrets:push` / deploy without approval.

## Mandatory End-of-Turn Documentation & Commit Rule
**Documentation sync is mandatory — every turn, no exceptions (root `AGENTS.md` §4.5).** A turn that leaves `TODO.md`/`README.md`/`../PROJECT_CONTEXT.md`/`../EXPANSION_CONTEXT.md` current-state stale (SHAs, ahead/push counts, test counts, deployed state) is incomplete; fix it in the same turn and commit with the code. Only exception: a purely read-only Q&A turn with no changes and no new verified state.
Before finishing **any** turn in `geohive`:
1. **Update Tracking & Context Docs:**
   - Update `TODO.md` (`geohive/TODO.md`) for any completed, added, or revised tasks.
   - Update `README.md` (`geohive/README.md`) if routes, migrations, secrets, email behavior, or verification commands changed.
   - Update `../PROJECT_CONTEXT.md` and `../EXPANSION_CONTEXT.md` (when present in the parent workspace) with verified commit SHAs, migration state, and architectural decisions.
   - Update `../igymweb/TODO.md` if changes affect `igymweb` public feeds, preview tokens, cache purges, or deploy workflows.
2. **Legal & Compliance Sync:**
   - Any change touching Firebase Auth, `geohive_session` cookies, Turnstile, event registrations/passes, email broadcasts, TLM tracking, member public profiles, or Backblaze B2 storage must update `src/pages/privacy.astro`, `src/pages/terms.astro`, minor/under-16 consent checkboxes, and broadcast opt-out/contact footers in the same turn.
3. **Commit Every Turn's Repo Changes:**
   - Always stage and commit all intended changes in `geohive` before ending the turn (`docs: ...`, `feat: ...`, `fix: ...`, etc.) and report the commit SHA.
   - Run `npm run cf-typegen`, `npm run check`, `npm run typecheck`, `npm run build`, and `npm test` before committing code/config changes.
   - Never commit `.dev.vars` or `.secrets.prod.json`, and do **not** `git push` unless explicitly asked.

## `geohive`-Specific Guardrails
- Keep `/api/public/config` strictly scoped to `scope = 'igymweb'` (never expose `geohive` or `global` configs publicly).
- Respect Cloudflare Free limits (`100k` Worker req/day, `5M` D1 rows read/day, `100k` D1 rows written/day, `5 req/min` Cache Purge API).
- Keep event broadcasts (`mode="broadcast"`) routed through Brevo/Resend rather than `igymyouth@gmail.com`.
