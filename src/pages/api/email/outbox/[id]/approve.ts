import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { requireEmailApprover } from "../../../../../lib/features-server";
import { dispatchQueuedEmail } from "../../../../../lib/email-outbox";
import { writeAuditLog } from "../../../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireEmailApprover(env, request);
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const id = params.id?.trim() || "";
  const result = await dispatchQueuedEmail(env, user, id);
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
    action: result.ok ? "email.approved_sent" : "email.approved_failed",
    targetType: "email_outbox",
    targetId: id,
    metadata: {
      provider: result.provider,
      messageId: result.messageId ?? null,
      error: result.error ?? null,
      category: result.email?.category ?? null,
      campaignId: result.email?.campaign_id ?? null,
    },
  });

  return Response.json({
    ok: result.ok,
    provider: result.provider,
    messageId: result.messageId ?? null,
    error: result.error ?? null,
    email: result.email,
  });
};
