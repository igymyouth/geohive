import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { canDispatchDeploy, isCoreAdmin } from "../../../lib/rbac";
import {
  ALLOWED_DEPLOY_WORKFLOW,
  triggerAttestedDeploy,
  type PublishStateRecord,
} from "../../../lib/github";
import type { DeployJobRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "deploys");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const admin = isCoreAdmin(user);

  const owner = env.GITHUB_OWNER || "igymyouth";
  const repo = env.GITHUB_REPO || "igymweb";

  const [jobsRes, pubState] = await Promise.all([
    env.DB.prepare("SELECT * FROM deploy_jobs ORDER BY created_at DESC LIMIT 40").all<DeployJobRecord>(),
    env.DB.prepare("SELECT * FROM publish_state WHERE target_repo = ?1")
      .bind(`${owner}/${repo}`)
      .first<PublishStateRecord>(),
  ]);

  const jobs = (jobsRes.results ?? []).map((job) => {
    if (admin) return job;
    const { payload_json: _payload, initiated_by_email: _email, error_message: _err, ...safeJob } = job;
    return safeJob;
  });

  return Response.json(
    { jobs, publishState: pubState ?? null },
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

  const summary = (body.summary || "Manual rebuild from GeoHive").trim().slice(0, 200);

  // Allowlist: only igymweb's ci.yml on its default branch may be dispatched,
  // and patch payloads are retired (see triggerAttestedDeploy).
  const requestedWorkflow = body.workflowFile?.trim();
  if (requestedWorkflow && requestedWorkflow !== ALLOWED_DEPLOY_WORKFLOW) {
    return Response.json(
      {
        error: `Unsupported deploy workflow "${requestedWorkflow}". Only "${ALLOWED_DEPLOY_WORKFLOW}" may be dispatched.`,
      },
      { status: 400 },
    );
  }
  const defaultBranch = env.GITHUB_DEFAULT_BRANCH || "master";
  const requestedBranch = body.targetBranch?.trim();
  if (requestedBranch && requestedBranch !== defaultBranch) {
    return Response.json(
      { error: `Unsupported deploy branch "${requestedBranch}". Only "${defaultBranch}" may be dispatched.` },
      { status: 400 },
    );
  }
  if (typeof body.payload?.patch === "string" && body.payload.patch.trim()) {
    return Response.json(
      { error: "Patch deploy payloads are retired; deploy via a normal git push." },
      { status: 400 },
    );
  }

  try {
    const result = await triggerAttestedDeploy(env, user, { summary });
    return Response.json(result, { status: result.dispatched || result.coalesced ? 202 : 200 });
  } catch {
    return Response.json({ error: "Invalid deploy request" }, { status: 400 });
  }
};
