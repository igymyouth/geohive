import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireEmailApprover } from "../../../../lib/features-server";
import type { EmailOutboxRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireEmailApprover(env, request);
  if (!gate.ok) return gate.response;

  const id = params.id?.trim() || "";
  const email = await env.DB.prepare("SELECT * FROM email_outbox WHERE id = ?1")
    .bind(id)
    .first<EmailOutboxRecord>();
  if (!email) return Response.json({ error: "Email not found." }, { status: 404 });

  return Response.json({ email }, { headers: { "cache-control": "no-store" } });
};
