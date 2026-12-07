import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { getSessionUser } from "../../../lib/session";
import { canDispatchDeploy } from "../../../lib/rbac";
import { triggerAttestedDeploy, type PublishStateRecord } from "../../../lib/github";
import type { DeployJobRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const owner = env.GITHUB_OWNER || "igymyouth";
  const repo = env.GITHUB_REPO || "igymweb";

  const [jobsRes, pubState] = await Promise.all([
    env.DB.prepare("SELECT * FROM deploy_jobs ORDER BY created_at DESC LIMIT 40").all<DeployJobRecord>(),
    env.DB.prepare("SELECT * FROM publish_state WHERE target_repo = ?1")
      .bind(`${owner}/${repo}`)
      .first<PublishStateRecord>(),
  ]);

  return Response.json(
    { jobs: jobsRes.results ?? [], publishState: pubState ?? null },
    { headers: { "cache-control": "no-store" } },
  );
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "deploys");
  if (!gate.ok) return gate.response;
  const user = gate.user;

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
  try {
    const result = await triggerAttestedDeploy(env, user, {
      summary,
      workflowFile: body.workflowFile?.trim() || undefined,
      targetBranch: body.targetBranch?.trim() || undefined,
      payload: body.payload,
    });
    return Response.json(result, { status: result.dispatched || result.coalesced ? 202 : 200 });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Invalid deploy request" },
      { status: 400 },
    );
  }
};
