import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../lib/cf-env";
import { getSessionUser } from "../../lib/session";
import { isCoreAdmin } from "../../lib/rbac";
import type { AuditLogRecord } from "../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isCoreAdmin(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const res = await env.DB.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100").all<AuditLogRecord>();
  return Response.json({ logs: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};
