import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { isCoreAdmin } from "../../../lib/rbac";
import { verifyRunnerSecret } from "../../../lib/github";
import type { CmsConfigRecord, DeployJobRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const isRunner = await verifyRunnerSecret(request, env);

  if (!isRunner) {
    const user = await getSessionUser(request, env);
    if (!user || !isCoreAdmin(user)) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const jobId = url.searchParams.get("id")?.trim() || "";
  if (!jobId) {
    return Response.json({ error: "Query param id is required." }, { status: 400 });
  }

  const job = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
    .bind(jobId)
    .first<DeployJobRecord>();
  if (!job) {
    return Response.json({ error: "Deploy job not found." }, { status: 404 });
  }

  if (isRunner && job.status === "dispatched") {
    await env.DB.prepare(
      `UPDATE deploy_jobs SET status = 'running', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1`,
    )
      .bind(job.id)
      .run();
  }

  const configsRes = await env.DB.prepare(
    "SELECT key, scope, value_json, version, updated_at FROM cms_configs WHERE scope IN ('igymweb', 'global')",
  ).all<Pick<CmsConfigRecord, "key" | "scope" | "value_json" | "version" | "updated_at">>();

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(job.payload_json || "{}");
  } catch {
    payload = {};
  }

  return Response.json(
    {
      job: {
        ...job,
        payload,
      },
      configs: configsRes.results ?? [],
    },
    { headers: { "cache-control": "no-store" } },
  );
};
