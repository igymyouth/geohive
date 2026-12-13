import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireEmailApprover } from "../../../../lib/features-server";
import type { EmailOutboxRecord } from "../../../../lib/types";

export const prerender = false;

const VALID_CATEGORIES = new Set([
  "events",
  "events-broadcast",
  "applications",
  "tlm",
  "transactional",
  "invites",
  "keepalive",
]);
const VALID_STATUSES = new Set(["queued", "sending", "sent", "failed", "rejected"]);

// List columns deliberately exclude text_body/html_body: previews are fetched
// per-row via GET /api/email/outbox/[id] so the list payload stays light and
// message bodies are not bulk-exposed even to approvers.
type OutboxListRow = Omit<EmailOutboxRecord, "text_body" | "html_body">;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireEmailApprover(env, request);
  if (!gate.ok) return gate.response;

  const category = url.searchParams.get("category") || "";
  const status = url.searchParams.get("status") || "";
  const campaignId = url.searchParams.get("campaignId") || "";
  if (category && !VALID_CATEGORIES.has(category)) {
    return Response.json({ error: "Invalid category." }, { status: 400 });
  }
  if (status && !VALID_STATUSES.has(status)) {
    return Response.json({ error: "Invalid status." }, { status: 400 });
  }

  const rawLimit = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 1), 100) : 50;
  const rawOffset = Number(url.searchParams.get("offset") ?? 0);
  const offset = Number.isFinite(rawOffset) ? Math.max(Math.floor(rawOffset), 0) : 0;

  const clauses: string[] = [];
  const bindings: Array<string | number> = [];
  if (category) {
    bindings.push(category);
    clauses.push(`category = ?${bindings.length}`);
  }
  if (status) {
    bindings.push(status);
    clauses.push(`status = ?${bindings.length}`);
  }
  if (campaignId) {
    bindings.push(campaignId);
    clauses.push(`campaign_id = ?${bindings.length}`);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";

  const res = await env.DB.prepare(
    `SELECT id, campaign_id, category, mode, to_address, to_name, subject, reply_to, status,
            requested_by_id, requested_by_email, requested_by_name,
            approved_by_id, approved_by_email, approved_at, rejection_reason,
            provider_used, provider_message_id, last_error, related_type, related_id,
            created_at, updated_at
     FROM email_outbox ${where} ORDER BY created_at DESC LIMIT ?${bindings.length + 1} OFFSET ?${bindings.length + 2}`,
  )
    .bind(...bindings, limit, offset)
    .all<OutboxListRow>();

  return Response.json(
    { emails: res.results ?? [], count: (res.results ?? []).length },
    { headers: { "cache-control": "no-store" } },
  );
};
