import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { canDispatchDeploy } from "../../../lib/rbac";
import { triggerAttestedDeploy } from "../../../lib/github";
import type { DeployJobRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const res = await env.DB.prepare(
    "SELECT * FROM deploy_jobs ORDER BY created_at DESC LIMIT 40",
  ).all<DeployJobRecord>();

  return Response.json({ jobs: res.results ?? [] }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as {
    summary?: string;
    workflowFile?: string;
    targetBranch?: string;
    scope?: "global" | "chapter";
    payload?: Record<string, unknown>;
  };

  const scope = body.scope === "chapter" ? "chapter" : "global";
  if (!canDispatchDeploy(user, scope)) {
    return Response.json({ error: "Forbidden for your role." }, { status: 403 });
  }

  const summary = (body.summary || "Manual attested rebuild from GeoHive").trim().slice(0, 200);
  const result = await triggerAttestedDeploy(env, user, {
    summary,
    workflowFile: body.workflowFile?.trim() || undefined,
    targetBranch: body.targetBranch?.trim() || undefined,
    payload: body.payload,
  });

  return Response.json(result, { status: result.dispatched ? 202 : 200 });
};
