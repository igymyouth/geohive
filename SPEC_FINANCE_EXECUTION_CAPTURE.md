# GeoHive Finance — Executed-First Logging, Payment Proofs & Share Capture

> **Status:** SPEC ONLY — not implemented. Written 2026-12-17 at operator request.
> **Scope:** `geohive` Expenses & Budgets tab (`/api/finance/*`, `FinancePanel`).
> **Decision:** Keep GeoHive (D1 + Firebase session + B2) as the system of record.
> No external finance tracker replaces the tab (see §11). Marginal hosting cost: $0.

---

## 1. Problem & model

Today the finance workflow is *authorize-before-spend*: an entry is submitted
`pending`, an approver approves it, then someone flips it to `paid`. The `paid`
transition asserts money moved but records nothing about **how** — no payment
method, no account, no external reference, and the single replaceable receipt
slot destroys prior evidence on replacement
(`src/pages/api/finance/receipt.ts` deletes the replaced B2 object).

The operator's model is *executed-first*, which matches how field spend
actually happens (UPI from a personal handle, cash from the chapter box, a card
swipe at a vendor):

1. Money moves in real life first (UPI / cash / card / bank transfer / cheque).
2. The executor logs it in GeoHive **after execution**, recording method,
   payer account, external reference (UPI transaction ID / UTR / cheque no.),
   and `executed_at` (when money moved — distinct from entry `created_at`).
3. **Payment proofs are tagged onto the entry** — UPI success screenshot,
   card slip, cash receipt photo — as immutable, hash-stamped attachments,
   distinct from the vendor invoice.
4. An approver verifies the proof after the fact. Screenshot-on-trust is the
   default; bank-statement reconciliation is an optional per-portfolio mode
   (§8), **not mandatory**.

Capture should be near-zero friction: from a payment app, tap **Share** →
GeoHive → draft opens prefilled (amount, txn ref, paid-to, date) with the
proof attached, ready for the executor to review and submit. Extraction is
on-device OCR + deterministic parsing — no LLM required (§6).

## 2. Goals / non-goals

**Goals**

- Every `paid` entry carries a truthful execution record (method, account
  label, `executed_at`, ref or an explicit no-reference reason).
- Multiple immutable proofs per entry (invoice / payment proof / delivery
  photo), SHA-256 stamped at upload, never silently replaced or deleted.
- Share-to-GeoHive capture on Android (PWA now, native shell later) with
  confidence-flagged prefill; human review before anything is submitted.
- Reconciliation mode is a toggle: `screenshot_trusted` (default) vs
  `statement_required` (deferred phase, §8).
- Offline-tolerant capture: shared content queues in IndexedDB and syncs.
- Zero new hosting, zero new auth: reuse portfolio grants, session cookie,
  B2 private bucket, audit log.

**Non-goals (v1)**

- No bank/statement sync, no Plaid/SimpleFIN, no auto-matching engine (§8).
- No LLM/vision-API inference by default (optional later for handwritten
  cash chits only, off by default, local-first).
- No cryptographic signatures / hash-chaining of entries (deferred; see §10).
- No external-app replacement (Firefly III / Actual / Ledgerly rejected, §11).
- Never auto-submit a captured draft; executor review is mandatory.

## 3. Workflow integration (no status enum breakage)

Keep the existing `pending → approved → paid` machine and segregation of
duties (no self-approve, canonical `ALLOWED_TRANSITIONS` in
`src/pages/api/finance/entries.ts`). Execution is an orthogonal record that
gates transitions:

| Path | Flow |
|---|---|
| Planned spend (existing) | `pending` → approver `approved` (authorization) → executor records execution (method/ref/`executed_at` + proof) → `paid` (settled in books; recurring spawn unchanged) |
| Executed-first (new) | Executor logs with execution record + ≥1 `payment_proof` → `pending` ("executed, awaiting verification") → approver views proof, `approved` = **proof verified** → `paid` |

Rules:

- Transition to `paid` **requires** an execution record: `payment_method`,
  `executed_at`, `payer_account_label`; `external_ref` required unless
  `payment_method = 'cash'` or a `no_ref_reason` is set (cash / verbal vendor).
  Violations → `400` with actionable message.
- `approved` on an entry that already has an execution record requires ≥1
  `payment_proof` attached (or manager override with audit note) — the
  approver is attesting they *saw the proof*, replacing today's blind flip.
- Execution fields on a `paid` entry are editable by managers only, audited;
  proofs are never edited (§4).
- `rejected`/`cancelled` paths unchanged. `attestation_level` derived for UI:
  `planned` | `proof_attested` (proof viewed by approver) |
  `statement_matched` (phase 3, §8).

## 4. Data model (Phase 1 migration, next unused number at implementation time)

```sql
-- Additive only; snake_case; never edit applied migrations.
ALTER TABLE finance_entries ADD COLUMN executed_at TEXT;
ALTER TABLE finance_entries ADD COLUMN payment_method TEXT
  CHECK (payment_method IN ('upi','cash','card','bank_transfer','cheque','other'));
ALTER TABLE finance_entries ADD COLUMN payer_account_label TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_entries ADD COLUMN external_ref TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_entries ADD COLUMN no_ref_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_entries ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX idx_finance_entries_idem
  ON finance_entries(submitted_by, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE finance_portfolios ADD COLUMN reconciliation_mode TEXT NOT NULL
  DEFAULT 'screenshot_trusted'
  CHECK (reconciliation_mode IN ('screenshot_trusted','statement_required'));

CREATE TABLE IF NOT EXISTS finance_entry_proofs (
  id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES finance_entries(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'payment_proof'
    CHECK (kind IN ('invoice','payment_proof','delivery_photo','other')),
  object_key TEXT NOT NULL,
  filename TEXT NOT NULL DEFAULT '',
  content_type TEXT NOT NULL DEFAULT '',
  bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL DEFAULT '',
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX idx_finance_proofs_entry ON finance_entry_proofs(entry_id, created_at);
```

Notes:

- **Backfill:** each existing non-null `receipt_object_key` becomes an
  `invoice` proof row (legacy columns kept for one transition release;
  reads prefer the proofs table; legacy receipt PUT becomes an alias that
  appends a proof instead of replacing+deleting).
- `payer_account_label` is free text in v1 (e.g. `HDFC ••1234`,
  `GPay …@okhdfcbank`, `Chapter cash box`) with a per-user datalist of
  recent labels in the UI. A normalized accounts table is a later option.
- `external_ref` is **warn-not-block** on duplicates: same ref twice in one
  portfolio usually means a double-log, but split payments legitimately
  share narrations — POST returns `duplicateRef` for UI confirmation, and
  the client resubmits with `confirmDuplicateRef: true`.
- Proofs are immutable rows. Correction = append a new proof; the old one
  stays (auditable). No proof DELETE in v1 except manager on an unverified
  entry, audited with reason.

## 5. API changes

All routes keep `prerender = false`, `requireFeatureAccess(..., "expenses")`,
portfolio permission checks, parameterized D1, and audit logging.

| Route | Change |
|---|---|
| `POST /api/finance/entries` | Accept `executedAt`, `paymentMethod`, `payerAccountLabel`, `externalRef`, `noRefReason`, `idempotencyKey`, `confirmDuplicateRef`. Validate enum, dates (`executed_at` ≤ now + 24h skew), lengths (ref ≤ 64, label ≤ 80). Duplicate-ref check per portfolio. Idempotent replay returns the existing entry (`200`, `deduplicated: true`). |
| `PATCH /api/finance/entries` | Accept execution fields (executor/assignee/submitter pre-`paid`; manager post-`paid`). Enforce §3 transition gates (`paid` requires execution; `approved` on executed entries requires a proof). Existing optimistic-lock (`WHERE status = ?`) and recurring-spawn logic unchanged. |
| `PUT /api/finance/proofs?entryId=&kind=` | Generalized from `receipt.ts`: same MIME/size (≤25 MiB) gates, same submitter/executor/assignee/manager attach gate (manager-only once entry is `approved`/`paid`), computes SHA-256 server-side over the received bytes, writes B2 under `finance/<slug>/…`, inserts proof row, audits `finance.proof_uploaded`. **Never deletes a prior object.** |
| `GET /api/finance/proofs?entryId=` | Metadata list (id, kind, filename, bytes, sha256, uploaded_by, created_at) — viewer-gated. |
| `GET /api/finance/proofs?proofId=` | Stream one proof via existing B2 proxy pattern (`finance/` namespace check, `Cache-Control: private, no-store`). `GET /api/finance/receipt` kept as alias for the latest `invoice` proof during transition. |
| `GET /api/finance` | Entries gain execution fields; add `proofs` array + per-entry `proofCount`/`hasPaymentProof`; people/portfolios unchanged. `FinanceEntryRecord` in `src/lib/types.ts` extended accordingly. |

Audit actions: `finance.proof_uploaded` (kind, sha256, bytes),
`finance.execution_recorded` (method, ref **masked to last 4**),
`finance.entry_verified` (approver viewed proof → approved transition).
Full refs/proofs never enter `/api/public/*`.

## 6. Share capture + on-device extraction

### 6.1 PWA (Phase 1)

- `public/manifest.webmanifest`: `display: standalone`, `start_url: /dashboard`,
  PNG icons 192/512 (generated from `favicon.svg`), and:

  ```json
  "share_target": {
    "action": "/finance/share-target/",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "title": "title", "text": "text", "url": "url",
      "files": [{ "name": "media", "accept": ["image/*", ".jpg", ".jpeg", ".png", ".webp"] }]
    }
  }
  ```

- `public/sw.js`: cache **app shell + static assets only**. Hard rule: never
  cache `/api/*` responses or proof images (financial data must not persist
  in HTTP cache). The SW intercepts the share POST, stores
  `{title, text, url, files}` into IndexedDB (`geohive-capture` / `pending`),
  replies `303` → `/dashboard?tab=expenses&capture=1`.
- Dashboard: `FinancePanel` checks for a pending capture on mount, shows a
  capture banner ("Shared payment found — review 4 fields"), prefills
  `FinanceEntryForm`, attaches the proof. Discard clears IndexedDB.
- **Reliability caveats (verified Dec 2026):** Chrome Android supports
  Web Share Target (text since 71, files since 76), but open Chromium bugs
  (Chrome 153 / Android 16–17) report image shares arriving empty while text
  shares work. iOS Safari has no Web Share Target. Mitigation in both cases:
  first-class **"Add from screenshot"** picker (file input + camera) in the
  entry form feeding the identical prefill pipeline. Treat the share sheet
  as a shortcut, never the only path.
- Offline: capture + draft queue in IndexedDB; submit uses
  `idempotencyKey` (§4) so reconnect retries cannot double-log.

### 6.2 Parser (`src/lib/finance-capture.ts`, pure + unit-tested)

Deterministic extraction over shared text **or** OCR output. Field rules:

- **Amount:** `₹`/`Rs.`/`INR`-anchored number, prefer the largest/labelled
  "Paid" amount; strip Indian digit grouping (`1,00,000` → `100000` minor).
- **External ref:** label-anchored (`UPI Transaction ID`, `Transaction ID`,
  `UTR`, `Ref No`, `Txn ID`) then labelled value on next line; fallback:
  standalone 12-digit / 16–22-char alphanum token. Normalize OCR confusions
  cautiously (0/O, 1/l) only outside the raw value — display raw, flag low
  confidence, never silently "correct" a ref.
- **Paid-to:** text after `Paid to` / `To:` / `Receiver`; VPA regex
  (`[\w.\-]{2,}@[a-z]{2,}`) preferred when present → prefill `vendor_or_source`.
- **Date/time:** `dd MMM yyyy, hh:mm a`, `dd/mm/yyyy`, ISO; fallback = now
  (executor confirms).
- **Method:** `upi` default when a UPI ref/VPA/label is detected; else unset.

Each extracted field carries `confidence: high | medium | low`; the review
UI highlights medium/low fields and requires the executor to confirm amount
and ref specifically. **Nothing auto-submits.**

### 6.3 OCR

- **Phase 1 — in-browser:** Tesseract.js, dynamically imported only on the
  capture path (WASM + eng data cached by the SW after first use). Free,
  local, private; known weakness on tiny ref text → hence confidence flags.
  *New dependency: requires explicit operator approval before adding.*
- **Phase 2 — native Android (gate: only if PWA image-share proves
  unreliable in practice):** thin Capacitor shell around the hosted
  dashboard registering `ACTION_SEND`/`ACTION_SEND_MULTIPLE` for
  `text/plain` + `image/*` (share-target plugin, e.g. Capgo
  `capacitor-share-target` — *new dependency, approval required*), OCR via
  ML Kit Text Recognition (bundled Latin model, on-device, free, offline).
  Same GeoHive APIs/UI; sideload APK initially. Verify session-cookie
  behaviour in WebView before committing. iOS share extension + Vision OCR
  only if iOS users materialize.

### 6.4 Capture UX summary

Capture banner → prefilled form (portfolio remembered per user, title
suggested as `Paid to <name>` / vendor, category default) → proof thumbnail
with kind selector (`payment_proof` default for shares) → submit. Manual
entry remains fully available; capture is an accelerator, not a gate.

## 7. Approver verification UX

Ledger rows gain execution/proof affordances: method + ref (masked middle),
`executed_at`, proof count/kind icons, `proof_attested` badge once approved.
Approver opens the proof (viewer-gated stream, `no-store`), then approves —
that click is the attestation and is audit-logged with the proof ids viewed.
Rejected executed entries return to the executor with the proof intact for
correction (append corrected proof; never replace).

## 8. Statement reconciliation (Phase 3 — toggle-gated, deferred)

Only when a portfolio sets `reconciliation_mode = 'statement_required'`:

- `finance_statement_lines` (account label, value date, signed amount minor,
  narration, external ref/UTR, running balance, import batch id) from CSV
  statement upload (parsed client-side, POSTed in batches).
- Matching: exact `external_ref` → amount + ±3-day window + direction
  suggestion → approver confirms. Matched entries gain
  `statement_matched` attestation; checkpoints per account/statement-date
  (statement balance vs ledger balance, difference acknowledged by name)
  make the ledger balance provable at a date.
- Cash accounts reconcile via physical cash-count checkpoints instead.
- Until Phase 3 ships, the mode column exists but only
  `screenshot_trusted` behaviour is enforced — no fake enforcement.

## 9. Privacy, legal & ops

- Refs, payer labels, and screenshots are sensitive financial/personal data:
  private B2 only (existing `finance/` namespace + viewer gate), never in
  public feeds, `no-store` on proof streams, SW never caches them, IndexedDB
  captures cleared on submit/discard. UI warns: "Payment screenshots may
  contain names/account details."
- Legal sync required at implementation (per workspace rule): `privacy.astro`
  (proofs/refs storage, retention with the entry, screenshot contents),
  `terms.astro` (executor attestation duty), igymweb/geolinks privacy pages
  only if cross-repo surfaces change (they should not).
- Cloudflare Free budget: proofs capped 25 MiB (existing), OCR is
  client-side (zero Worker inference cost), proof rows are tiny. No cron.

## 10. Deferred / future

- Entry hash-chaining + per-attester signatures (WebAuthn/passkey): the
  `sha256` proof stamps and masked-ref audit trail are the designed-on-ramp;
  full signing is a later phase only if external audit demands
  non-repudiation beyond "named approver viewed proof X".
- Optional cloud vision toggle for handwritten cash chits (off by default).
- Normalized payer-accounts table; recurring-bill execution auto-prompt.

## 11. Alternatives considered (Dec 2026 research)

| Option | Why rejected as replacement |
|---|---|
| Firefly III (AGPLv3, PHP/MySQL) | Mature ledger + REST API + good third-party mobile apps, and its post-facto model matches §1 — but one administration cannot be shared between users with different rights (official docs), so per-portfolio submitter/approver/manager RBAC and *who attested* are lost. Separate PHP/DB host + own auth. |
| Actual Budget (MIT, Node) | PWA/desktop, OIDC multi-user is Basic/Admin per whole budget; no approval workflow; `@actual-app/api` needs a local filesystem cache — incompatible with Workers/D1. |
| Ledgerly (`d4rkNinja/ledgerly-app`, MIT, Go/MongoDB) | Closest on paper (workspace roles, expense-claim review, statement checkpoints) but transactions are explicitly **not** linked to its claim-approval flow in its own docs; 4-star/24-commit maturity, MongoDB replica set, own auth, no production compose. At most a parallel pilot. |
| Beancount/hledger + Fava | Git-signed plain-text ledgers are auditable, but no multi-user approval workflow; best used as an export format, not the product. |

## 12. Implementation phases & verification

- [ ] **Phase 1a — data + API:** migration (§4), types, entries/proofs
  endpoints (§5), transition gates, backfill, Idempotency-Key dedupe.
  *Touches:* `migrations/0023_finance_execution_proofs.sql` (next free number
  at implementation time), `src/lib/types.ts`, `src/lib/finance.ts`,
  `src/lib/finance-server.ts`, `src/pages/api/finance/{entries,index,receipt}.ts`,
  new `src/pages/api/finance/proofs.ts`, `src/components/Finance{Panel,LedgerCard,EntryForm,PortfolioAdmin}.tsx`,
  `tests/core.test.mjs`, `tests/integration.test.mjs`.
- [ ] **Phase 1b — PWA capture:** manifest + SW + IndexedDB queue,
  `finance-capture.ts` parser + unit fixtures (synthetic GPay/PhonePe/BHIM/
  bank texts, no real PII), Tesseract.js lazy OCR (**dependency approval
  required**), capture banner + screenshot picker fallback in the form.
- [ ] **Phase 1c — verification UX + legal:** ledger proof badges/viewer,
  `reconciliation_mode` admin select (stored; screenshot-trusted enforced),
  privacy/terms sync.
- [ ] **Phase 2 (gate: PWA image-share unreliable):** Capacitor Android
  shell + ML Kit OCR (**dependency approval required**), device checklist.
- [ ] **Phase 3 (gate: a portfolio opts into `statement_required`):**
  statement import, matching, checkpoints (§8).

*Verify (each phase):* `npm run db:migrate:local`, `npm run lint`,
`npm run build && npm test` (unit: parser fixtures incl. Indian grouping,
label variants, OCR-confusion flags; integration: execution-field
validation, `paid`-without-execution `400`, proof gates/hash/immutability,
duplicate-ref warning, idempotent replay, legacy-receipt alias). Manual
device pass: Android text share, image share (or picker fallback), offline
queue → reconnect dedupe, iOS picker fallback. `db:migrate:remote` only
with explicit operator approval.
