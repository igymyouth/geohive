import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import {
  advanceRecurringDueDate,
  hasPortfolioPermission,
  normalizeCurrencyCode,
} from "../../../lib/finance";
import { requirePortfolioPermission } from "../../../lib/finance-server";
import { deleteB2Object, parseB2Config } from "../../../lib/b2";
import { writeAuditLog } from "../../../lib/audit";
import type {
  FinanceCadence,
  FinanceEntryKind,
  FinanceEntryRecord,
  FinanceEntryStatus,
} from "../../../lib/types";

export const prerender = false;

const VALID_KINDS = new Set<FinanceEntryKind>([
  "recurring_bill",
  "expense",
  "event_grant",
  "inflow",
  "reimbursement",
]);
const VALID_CADENCES = new Set<FinanceCadence>(["none", "monthly", "quarterly", "annual"]);
const VALID_STATUSES = new Set<FinanceEntryStatus>([
  "pending",
  "approved",
  "paid",
  "rejected",
  "cancelled",
]);

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const body = (await request.json().catch(() => ({}))) as {
    portfolioId?: string;
    entryKind?: FinanceEntryKind;
    title?: string;
    vendorOrSource?: string;
    category?: string;
    amountMinor?: number;
    currency?: string;
    isRecurring?: boolean;
    cadence?: FinanceCadence;
    nextDueAt?: string | null;
    eventId?: string | null;
    notes?: string;
    autoApprove?: boolean;
  };

  const portfolioId = (body.portfolioId || "").trim();
  if (!portfolioId) return Response.json({ error: "portfolioId is required." }, { status: 400 });

  const access = await requirePortfolioPermission(env, user, portfolioId, "submitter");
  if (!access.ok) return access.response;

  const entryKind: FinanceEntryKind = VALID_KINDS.has(body.entryKind as FinanceEntryKind)
    ? body.entryKind!
    : "expense";
  const title = (body.title || "").trim();
  if (title.length < 2 || title.length > 160) {
    return Response.json({ error: "Title must be 2–160 characters." }, { status: 400 });
  }

  const amountMinor = Math.floor(Number(body.amountMinor || 0));
  if (!Number.isFinite(amountMinor) || amountMinor <= 0 || amountMinor > 100_000_000_000) {
    return Response.json({ error: "amountMinor must be a positive integer." }, { status: 400 });
  }

  const cadence: FinanceCadence = VALID_CADENCES.has(body.cadence as FinanceCadence)
    ? body.cadence!
    : entryKind === "recurring_bill"
      ? "monthly"
      : "none";
  const isRecurring = Boolean(body.isRecurring || entryKind === "recurring_bill") && cadence !== "none";
  const currency = body.currency ? normalizeCurrencyCode(body.currency) : access.portfolio.currency;
  if (currency !== access.portfolio.currency) {
    return Response.json({ error: "Entry currency must match the portfolio currency." }, { status: 400 });
  }
  if (body.nextDueAt && Number.isNaN(Date.parse(body.nextDueAt))) {
    return Response.json({ error: "nextDueAt must be a valid date." }, { status: 400 });
  }
  const eventId = body.eventId?.trim() || null;

  if (eventId) {
    const ev = await env.DB.prepare("SELECT id FROM events WHERE id = ?1")
      .bind(eventId)
      .first<{ id: string }>();
    if (!ev) return Response.json({ error: "Referenced event not found." }, { status: 400 });
  }

  // Segregation of duties: a new entry always starts pending — the submitter
  // can never auto-approve their own submission (autoApprove is ignored).
  const initialStatus: FinanceEntryStatus = "pending";

  const id = `fin_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO finance_entries (
       id, portfolio_id, entry_kind, title, vendor_or_source, category,
       amount_minor, currency, is_recurring, cadence, next_due_at, event_id,
       status, notes, submitted_by, approved_by
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)`,
  )
    .bind(
      id,
      portfolioId,
      entryKind,
      title,
      (body.vendorOrSource || "").trim().slice(0, 120),
      (body.category || "general").trim().slice(0, 60),
      amountMinor,
      currency,
      isRecurring ? 1 : 0,
      cadence,
      body.nextDueAt ? body.nextDueAt.trim() : null,
      eventId,
      initialStatus,
      String(body.notes ?? "").trim().slice(0, 1000),
      user.id,
      null,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "finance.entry_created",
    targetType: "finance_entry",
    targetId: id,
    metadata: { portfolioId, entryKind, amountMinor, currency, isRecurring },
  });

  const saved = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(id)
    .first<FinanceEntryRecord>();
  return Response.json({ entry: saved }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    status?: FinanceEntryStatus;
    notes?: string;
    advanceCycle?: boolean;
  };

  const entryId = (body.id || "").trim();
  if (!entryId) return Response.json({ error: "Entry id is required." }, { status: 400 });

  const existing = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(entryId)
    .first<FinanceEntryRecord>();
  if (!existing) return Response.json({ error: "Finance entry not found." }, { status: 404 });

  const access = await requirePortfolioPermission(env, user, existing.portfolio_id, "approver");
  if (!access.ok) return access.response;

  const nextStatus: FinanceEntryStatus = VALID_STATUSES.has(body.status as FinanceEntryStatus)
    ? body.status!
    : existing.status;

  // Status state machine + segregation of duties: pending -> approved ->
  // paid (or rejected/cancelled from pending/approved); terminal states do
  // not reopen, paid cannot be reached directly from pending, and nobody
  // approves/pays their own submission.
  const ALLOWED_TRANSITIONS: Record<FinanceEntryStatus, FinanceEntryStatus[]> = {
    pending: ["approved", "rejected", "cancelled"],
    approved: ["paid", "cancelled"],
    paid: [],
    rejected: [],
    cancelled: [],
  };
  if (nextStatus !== existing.status && !ALLOWED_TRANSITIONS[existing.status].includes(nextStatus)) {
    return Response.json(
      { error: `Invalid finance entry transition: ${existing.status} -> ${nextStatus}.` },
      { status: 400 },
    );
  }
  if (nextStatus === "approved" && existing.submitted_by === user.id) {
    return Response.json(
      { error: "Forbidden: you cannot approve your own submission." },
      { status: 403 },
    );
  }
  if (
    nextStatus === "paid" &&
    existing.submitted_by === user.id &&
    existing.approved_by === user.id
  ) {
    return Response.json(
      { error: "Forbidden: a self-approved entry cannot be paid by its submitter." },
      { status: 403 },
    );
  }

  const paidAt =
    nextStatus === "paid"
      ? existing.paid_at || new Date().toISOString()
      : existing.paid_at;
  const approvedBy =
    nextStatus === "approved" || nextStatus === "paid"
      ? existing.approved_by || user.id
      : existing.approved_by;

  const updateRes = await env.DB.prepare(
    `UPDATE finance_entries
     SET status = ?1,
         notes = ?2,
         approved_by = ?3,
         paid_at = ?4,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?5 AND status = ?6`,
  )
    .bind(
      nextStatus,
      body.notes !== undefined ? String(body.notes).trim().slice(0, 1000) : existing.notes,
      approvedBy,
      paidAt,
      existing.id,
      existing.status,
    )
    .run();
  if ((updateRes.meta?.changes ?? 0) === 0) {
    return Response.json(
      { error: "Finance entry was modified concurrently; reload and retry." },
      { status: 409 },
    );
  }

  let spawnedNextId: string | null = null;
  if (
    nextStatus === "paid" &&
    existing.status !== "paid" &&
    existing.is_recurring === 1 &&
    existing.cadence !== "none" &&
    body.advanceCycle !== false
  ) {
    const nextDue = advanceRecurringDueDate(existing.next_due_at, existing.cadence);
    spawnedNextId = `fin_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO finance_entries (
         id, portfolio_id, entry_kind, title, vendor_or_source, category,
         amount_minor, currency, is_recurring, cadence, next_due_at, event_id,
         status, notes, submitted_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9, ?10, ?11, 'pending', ?12, ?13)`,
    )
      .bind(
        spawnedNextId,
        existing.portfolio_id,
        existing.entry_kind,
        existing.title,
        existing.vendor_or_source,
        existing.category,
        existing.amount_minor,
        existing.currency,
        existing.cadence,
        nextDue,
        existing.event_id,
        existing.notes,
        existing.submitted_by ?? user.id,
      )
      .run();
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "finance.entry_updated",
    targetType: "finance_entry",
    targetId: existing.id,
    metadata: { nextStatus, spawnedNextId },
  });

  const updated = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(existing.id)
    .first<FinanceEntryRecord>();
  return Response.json({ entry: updated, spawnedNextId });
};

export const DELETE: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const entryId = (url.searchParams.get("id") || "").trim();
  if (!entryId) return Response.json({ error: "id query param is required." }, { status: 400 });

  const existing = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(entryId)
    .first<FinanceEntryRecord>();
  if (!existing) return Response.json({ error: "Finance entry not found." }, { status: 404 });

  const access = await requirePortfolioPermission(env, user, existing.portfolio_id, "submitter");
  if (!access.ok) return access.response;

  const isManager = hasPortfolioPermission(access.permission, "manager");
  const isOwnPending = existing.submitted_by === user.id && existing.status === "pending";
  if (!isManager && !isOwnPending) {
    return Response.json(
      { error: "Forbidden: only portfolio managers can delete approved/other users' entries." },
      { status: 403 },
    );
  }
  if (existing.status === "paid") {
    return Response.json({ error: "Paid finance entries cannot be deleted." }, { status: 409 });
  }

  await env.DB.prepare("DELETE FROM finance_entries WHERE id = ?1").bind(entryId).run();
  if (existing.receipt_object_key && parseB2Config(env)) {
    await deleteB2Object(env, existing.receipt_object_key).catch(() => null);
  }
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "finance.entry_deleted",
    targetType: "finance_entry",
    targetId: entryId,
  });

  return Response.json({ ok: true });
};
