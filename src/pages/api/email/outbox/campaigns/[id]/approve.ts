import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../../lib/cf-env";
import { requireEmailApprover } from "../../../../../../lib/features-server";
import { dispatchQueuedEmail } from "../../../../../../lib/email-outbox";
import { writeAuditLog } from "../../../../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireEmailApprover(env, request);
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const campaignId = params.id?.trim() || "";
  const res = await env.DB.prepare(
    `SELECT id FROM email_outbox
     WHERE campaign_id = ?1 AND status IN ('queued', 'failed')
     ORDER BY created_at ASC LIMIT 500`,
  )
    .bind(campaignId)
    .all<{ id: string }>();
  const rows = res.results ?? [];

  let sentCount = 0;
  let failedCount = 0;
  const providerCounts: Record<string, number> = {};
  for (const row of rows) {
    const result = await dispatchQueuedEmail(env, user, row.id);
    if (result.ok) {
      sentCount += 1;
      const p = result.provider || "unknown";
      providerCounts[p] = (providerCounts[p] || 0) + 1;
    } else if (result.reason === "not_queued") {
      // Lost a concurrent claim race; not this approver's send.
      continue;
    } else {
      failedCount += 1;
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "email.campaign_approved",
    targetType: "email_campaign",
    targetId: campaignId,
    metadata: { total: rows.length, sentCount, failedCount, providerCounts },
  });

  return Response.json({
    ok: sentCount > 0 || rows.length === 0,
    campaignId,
    total: rows.length,
    sentCount,
    failedCount,
    providerCounts,
  });
};
