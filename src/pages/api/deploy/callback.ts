import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { completeDeployJob, verifyRunnerSecret } from "../../../lib/github";

export const prerender = false;

const VALID_STATUSES = new Set(["running", "succeeded", "failed"]);

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const isRunner = await verifyRunnerSecret(request, env, "DEPLOY_CALLBACK_SECRET");
  if (!isRunner) {
    return Response.json({ error: "Unauthorized runner callback." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    jobId?: string;
    status?: "running" | "succeeded" | "failed";
    githubRunId?: string;
    commitSha?: string;
    errorMessage?: string;
  };

  const jobId = (body.jobId || "").trim();
  if (!jobId) {
    return Response.json({ error: "jobId is required." }, { status: 400 });
  }
  if (!body.status || !VALID_STATUSES.has(body.status)) {
    return Response.json({ error: "status must be running, succeeded, or failed." }, { status: 400 });
  }

  try {
    const result = await completeDeployJob(env, {
      jobId,
      status: body.status,
      githubRunId: body.githubRunId?.trim(),
      commitSha: body.commitSha?.trim(),
      errorMessage: body.errorMessage?.trim().slice(0, 400),
    });
    return Response.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Callback failed";
    return Response.json({ error: msg }, { status: msg.includes("not found") ? 404 : 500 });
  }
};
