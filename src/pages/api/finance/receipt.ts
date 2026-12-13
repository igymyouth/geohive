import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { requirePortfolioPermission } from "../../../lib/finance-server";
import { hasPortfolioPermission } from "../../../lib/finance";
import {
  deleteB2Object,
  getB2Object,
  isAllowedMediaMime,
  isSafeObjectKey,
  parseB2Config,
  putB2Object,
  sanitizeMediaFilename,
} from "../../../lib/b2";
import { buildB2ProxyResponse } from "../../../lib/media-server";
import { writeAuditLog } from "../../../lib/audit";
import type { FinanceEntryRecord } from "../../../lib/types";

export const prerender = false;

const MAX_RECEIPT_BYTES = 25 * 1024 * 1024;

export const PUT: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;
  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const entryId = (url.searchParams.get("entryId") || "").trim();
  if (!entryId) return Response.json({ error: "entryId is required." }, { status: 400 });

  const entry = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(entryId)
    .first<FinanceEntryRecord>();
  if (!entry) return Response.json({ error: "Finance entry not found." }, { status: 404 });

  const access = await requirePortfolioPermission(env, gate.user, entry.portfolio_id, "submitter");
  if (!access.ok) return access.response;

  // Evidence integrity: replacing a receipt on an approved/paid entry is a
  // manager-only action, and otherwise only the submitter may attach one.
  // (Replacement deletes the previous B2 object, so this gate matters.)
  const isManager = hasPortfolioPermission(access.permission, "manager");
  const isSubmitter = entry.submitted_by === gate.user.id;
  const isResponsibleOrExecutor =
    entry.assigned_to_user_id === gate.user.id || entry.executor_user_id === gate.user.id;
  if ((entry.status === "approved" || entry.status === "paid") && !isManager) {
    return Response.json(
      { error: "Only portfolio managers can replace receipts on approved or paid entries." },
      { status: 403 },
    );
  }
  if (!isSubmitter && !isResponsibleOrExecutor && !isManager) {
    return Response.json(
      { error: "Forbidden: only the submitter, responsible assignee, executor, or a portfolio manager can attach a receipt." },
      { status: 403 },
    );
  }

  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!isAllowedMediaMime(contentType, "public")) {
    return Response.json({ error: `Unsupported receipt MIME: ${contentType || "unknown"}` }, { status: 400 });
  }

  const declaredLength = Number(request.headers.get("content-length") || "0");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RECEIPT_BYTES) {
    return Response.json({ error: "Receipt must be between 1 byte and 25 MiB." }, { status: 413 });
  }

  const buf = new Uint8Array(await request.arrayBuffer());
  if (buf.byteLength === 0 || buf.byteLength > MAX_RECEIPT_BYTES) {
    return Response.json({ error: "Receipt must be between 1 byte and 25 MiB." }, { status: 400 });
  }

  const safeName = sanitizeMediaFilename(url.searchParams.get("filename") || "receipt");
  const yyyyMm = new Date().toISOString().slice(0, 7);
  const nonce = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const objectKey = `finance/${access.portfolio.slug}/${yyyyMm}/${nonce}-${safeName}`;

  const putRes = await putB2Object(env, {
    objectKey,
    contentType,
    contentLength: buf.byteLength,
    body: buf,
  });
  if (!putRes.ok) {
    return Response.json({ error: "B2 receipt upload failed." }, { status: 502 });
  }

  const replacedObjectKey = entry.receipt_object_key;

  await env.DB.prepare(
    `UPDATE finance_entries
     SET receipt_object_key = ?1,
         receipt_filename = ?2,
         receipt_content_type = ?3,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?4`,
  )
    .bind(objectKey, safeName, contentType, entry.id)
    .run();

  // The new receipt is attached; delete the replaced B2 object best-effort.
  if (replacedObjectKey && replacedObjectKey !== objectKey) {
    await deleteB2Object(env, replacedObjectKey).catch(() => null);
  }

  await writeAuditLog(env, {
    actorId: gate.user.id,
    actorEmail: gate.user.email,
    action: "finance.receipt_uploaded",
    targetType: "finance_entry",
    targetId: entry.id,
    metadata: { objectKey, filename: safeName, bytes: buf.byteLength, replacedObjectKey: replacedObjectKey ?? null },
  });

  return Response.json({ ok: true, objectKey, filename: safeName }, { status: 201 });
};

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const entryId = (url.searchParams.get("entryId") || "").trim();
  if (!entryId) return Response.json({ error: "entryId is required." }, { status: 400 });

  const entry = await env.DB.prepare("SELECT * FROM finance_entries WHERE id = ?1")
    .bind(entryId)
    .first<FinanceEntryRecord>();
  if (!entry || !entry.receipt_object_key) {
    return Response.json({ error: "Receipt not found." }, { status: 404 });
  }

  const access = await requirePortfolioPermission(env, gate.user, entry.portfolio_id, "viewer");
  if (!access.ok) return access.response;

  if (!isSafeObjectKey(entry.receipt_object_key, "finance/")) {
    return Response.json({ error: "Invalid receipt key." }, { status: 400 });
  }
  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const upstream = await getB2Object(env, entry.receipt_object_key);
  if (!upstream.ok) {
    return Response.json({ error: "Receipt fetch failed." }, { status: upstream.status === 404 ? 404 : 502 });
  }

  return buildB2ProxyResponse(upstream, {
    filename: entry.receipt_filename || "receipt",
    contentType: entry.receipt_content_type || undefined,
    cacheControl: "private, no-store",
    inline: true,
  });
};
