# `geohive` (`igymyouth/geohive`) — Agent Execution Standards

## Mandatory End-of-Turn Documentation & Commit Rule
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
