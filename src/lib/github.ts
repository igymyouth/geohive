import type { DeployJobRecord, GeoHiveEnv, SessionUser } from "./types";
import { writeAuditLog } from "./audit";

export interface DispatchBuildInput {
  summary: string;
  workflowFile?: string;
  targetBranch?: string;
  payload?: Record<string, unknown>;
  passInputs?: boolean;
}

export async function triggerAttestedDeploy(
  env: GeoHiveEnv,
  user: SessionUser,
  input: DispatchBuildInput,
): Promise<{ job: DeployJobRecord; dispatched: boolean; note?: string }> {
  const owner = env.GITHUB_OWNER || "igymyouth";
  const repo = env.GITHUB_REPO || "igymweb";
  const branch = input.targetBranch || env.GITHUB_DEFAULT_BRANCH || "master";
  const workflowFile = input.workflowFile || env.GITHUB_DEPLOY_WORKFLOW || "sheet-sync-deploy.yml";
  const jobId = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;

  await env.DB.prepare(
    `INSERT INTO deploy_jobs (
       id, target_repo, workflow_file, target_branch, summary, payload_json,
       initiated_by_id, initiated_by_name, initiated_by_email, initiated_by_role, status
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'queued')`,
  )
    .bind(
      jobId,
      `${owner}/${repo}`,
      workflowFile,
      branch,
      input.summary,
      JSON.stringify(input.payload ?? {}),
      user.id,
      user.displayName,
      user.email,
      user.role,
    )
    .run();

  const token = env.GITHUB_TOKEN?.trim();
  if (!token) {
    await env.DB.prepare(
      `UPDATE deploy_jobs SET status = 'failed', error_message = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?2`,
    )
      .bind("GITHUB_TOKEN is not configured", jobId)
      .run();

    const failedJob = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
      .bind(jobId)
      .first<DeployJobRecord>();
    return {
      job: failedJob!,
      dispatched: false,
      note: "Recorded job attestation in D1, but GITHUB_TOKEN is missing so workflow_dispatch was not called.",
    };
  }

  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`;
  const includeInputs = input.passInputs ?? workflowFile === "geohive-deploy.yml";

  const bodyPayload: Record<string, unknown> = { ref: branch };
  if (includeInputs) {
    bodyPayload.inputs = {
      job_id: jobId,
      author_name: user.displayName,
      author_email: user.email,
    };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/vnd.github+json",
      "user-agent": "GeoHive-Control-Centre/1.0",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
    },
    body: JSON.stringify(bodyPayload),
  });

  if (!res.ok) {
    const errText = await res.text();
    await env.DB.prepare(
      `UPDATE deploy_jobs SET status = 'failed', error_message = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?2`,
    )
      .bind(`GitHub dispatch ${res.status}: ${errText.slice(0, 250)}`, jobId)
      .run();

    const failedJob = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
      .bind(jobId)
      .first<DeployJobRecord>();
    return {
      job: failedJob!,
      dispatched: false,
      note: `GitHub API returned ${res.status}: ${errText.slice(0, 180)}`,
    };
  }

  await env.DB.prepare(
    `UPDATE deploy_jobs SET status = 'dispatched', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1`,
  )
    .bind(jobId)
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "deploy.dispatched",
    targetType: "deploy_job",
    targetId: jobId,
    metadata: {
      repo: `${owner}/${repo}`,
      workflowFile,
      branch,
      summary: input.summary,
    },
  });

  const job = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
    .bind(jobId)
    .first<DeployJobRecord>();

  return { job: job!, dispatched: true };
}
