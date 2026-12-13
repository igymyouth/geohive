import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { requireEmailApprover } from "../../../../../lib/features-server";
import { rejectQueuedEmail } from "../../../../../lib/email-outbox";
import { writeAuditLog } from "../../../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireEmailApprover(env, request);
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as { reason?: string };
  const reason = String(body.reason ?? "").trim().slice(0, 300);

  const id = params.id?.trim() || "";
  const result = await rejectQueuedEmail(env, user, id, reason);
  if (result.reason === "not_found") {
    return Response.json({ error: "Email not found." }, { status: 404 });
  }
  if (result.reason === "not_queued") {
    return Response.json(
      { error: "Email is not queued (already sent, sending, or rejected).", email: result.email },
      { status: 409 },
    );
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "email.rejected",
    targetType: "email_outbox",
    targetId: id,
    metadata: {
      reason: reason || null,
      category: result.email?.category ?? null,
      campaignId: result.email?.campaign_id ?? null,
    },
  });

  return Response.json({ ok: true, email: result.email });
};
