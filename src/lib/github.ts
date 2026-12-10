import type { DeployJobRecord, GeoHiveEnv, SessionUser } from "./types";
import { writeAuditLog } from "./audit";

export interface DispatchBuildInput {
  summary: string;
  workflowFile?: string;
  targetBranch?: string;
  payload?: Record<string, unknown>;
  passInputs?: boolean;
}

export interface PublishStateRecord {
  target_repo: string;
  status: "idle" | "building";
  dirty: number;
  active_job_id: string | null;
  lock_until: string | null;
  updated_at: string;
}

const LOCK_DURATION_MS = 15 * 60 * 1000;

export function isSafeDiffPayload(patchText: string): { safe: boolean; reason?: string } {
  const lines = patchText.replace(/\r\n/g, "\n").split("\n");
  for (const line of lines) {
    let candidate = "";
    if (line.startsWith("diff --git ")) {
      const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
      candidate = m ? `${m[1]}\n${m[2]}` : line;
    } else if (line.startsWith("--- ") || line.startsWith("+++ ")) {
      candidate = line.slice(4).replace(/^[ab]\//, "").trim();
    }
    if (!candidate) continue;

    for (const p of candidate.split("\n")) {
      const norm = p.trim().replace(/\\/g, "/");
      if (norm === "/dev/null" || !norm) continue;
      if (
        norm.startsWith("/") ||
        norm.includes("..") ||
        norm.startsWith(".github/workflows/") ||
        norm === ".github/workflows" ||
        norm.startsWith(".git/")
      ) {
        return { safe: false, reason: `Disallowed path in diff: ${norm}` };
      }
    }
  }
  return { safe: true };
}

export async function verifyRunnerSecret(request: Request, env: Partial<GeoHiveEnv>): Promise<boolean> {
  const configured = env.DEPLOY_CALLBACK_SECRET?.trim();
  if (!configured) return false;

  const auth = request.headers.get("authorization");
  const headerToken = request.headers.get("x-geohive-runner-token");
  const supplied = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : (headerToken || "").trim();
  if (!supplied) return false;

  const enc = new TextEncoder();
  const [aHash, bHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(configured)),
    crypto.subtle.digest("SHA-256", enc.encode(supplied)),
  ]);
  const a = new Uint8Array(aHash);
  const b = new Uint8Array(bHash);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The only workflow GeoHive may dispatch, on the default branch only. */
export const ALLOWED_DEPLOY_WORKFLOW = "ci.yml";

async function dispatchToGitHub(
  env: GeoHiveEnv,
  job: DeployJobRecord,
  passInputs?: boolean,
): Promise<{ ok: boolean; error?: string }> {
  // Sink-side allowlist: never dispatch a stored job row naming another
  // workflow or branch (e.g. legacy queued rows from before the allowlist).
  if (job.workflow_file !== ALLOWED_DEPLOY_WORKFLOW) {
    return { ok: false, error: `Refusing to dispatch non-allowlisted workflow "${job.workflow_file}".` };
  }
  if (job.target_branch !== (env.GITHUB_DEFAULT_BRANCH || "master")) {
    return { ok: false, error: `Refusing to dispatch non-default branch "${job.target_branch}".` };
  }
  const token = env.GITHUB_TOKEN?.trim();
  if (!token) {
    return { ok: false, error: "GITHUB_TOKEN is not configured" };
  }

  const [owner, repo] = job.target_repo.split("/");
  const endpoint = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(job.workflow_file)}/dispatches`;
  const includeInputs = passInputs ?? job.workflow_file === "ci.yml";

  const bodyPayload: Record<string, unknown> = { ref: job.target_branch };
  if (includeInputs) {
    bodyPayload.inputs = {
      job_id: job.id,
      author_name: job.initiated_by_name,
      author_email: job.initiated_by_email,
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
    return { ok: false, error: `GitHub dispatch ${res.status}: ${errText.slice(0, 220)}` };
  }
  return { ok: true };
}

export async function triggerAttestedDeploy(
  env: GeoHiveEnv,
  user: SessionUser,
  input: DispatchBuildInput,
): Promise<{ job: DeployJobRecord; dispatched: boolean; coalesced?: boolean; note?: string }> {
  const owner = env.GITHUB_OWNER || "igymyouth";
  const repo = env.GITHUB_REPO || "igymweb";
  const targetRepo = `${owner}/${repo}`;
  const defaultBranch = env.GITHUB_DEFAULT_BRANCH || "master";
  const branch = input.targetBranch || defaultBranch;
  const workflowFile = input.workflowFile || ALLOWED_DEPLOY_WORKFLOW;

  // Deploy dispatch is allowlisted to the igymweb CI workflow on its default
  // branch. Arbitrary workflow/branch dispatch and attested patch payloads
  // are retired: igymweb deploys itself on every push to master (ci.yml,
  // contents:read), CMS content is served live over SSR, and the former
  // patch workflow (contents:write + git apply) was removed. A dispatch here
  // is only an on-demand rebuild of the current default-branch code.
  if (workflowFile !== ALLOWED_DEPLOY_WORKFLOW) {
    throw new Error(
      `Unsupported deploy workflow "${workflowFile}". Only "${ALLOWED_DEPLOY_WORKFLOW}" may be dispatched.`,
    );
  }
  if (branch !== defaultBranch) {
    throw new Error(`Unsupported deploy branch "${branch}". Only "${defaultBranch}" may be dispatched.`);
  }
  if (typeof input.payload?.patch === "string" && input.payload.patch.trim()) {
    throw new Error("Patch deploy payloads are retired; deploy via a normal git push.");
  }

  const jobId = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO deploy_jobs (
       id, target_repo, workflow_file, target_branch, summary, payload_json,
       initiated_by_id, initiated_by_name, initiated_by_email, initiated_by_role, status
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'queued')`,
  )
    .bind(
      jobId,
      targetRepo,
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

  const pubState = await env.DB.prepare("SELECT * FROM publish_state WHERE target_repo = ?1")
    .bind(targetRepo)
    .first<PublishStateRecord>();

  const lockActive =
    pubState?.status === "building" &&
    pubState.lock_until &&
    Date.parse(pubState.lock_until) > Date.now();

  if (lockActive) {
    await env.DB.prepare(
      `UPDATE publish_state
       SET dirty = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE target_repo = ?1`,
    )
      .bind(targetRepo)
      .run();

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "deploy.coalesced_dirty",
      targetType: "deploy_job",
      targetId: jobId,
      metadata: { targetRepo, activeJobId: pubState.active_job_id },
    });

    const queuedJob = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
      .bind(jobId)
      .first<DeployJobRecord>();
    return {
      job: queuedJob!,
      dispatched: false,
      coalesced: true,
      note: `Active build (${pubState.active_job_id}) is running; queued and marked dirty for 1 automatic follow-up build.`,
    };
  }

  const lockUntil = new Date(Date.now() + LOCK_DURATION_MS).toISOString();
  await env.DB.prepare(
    `INSERT INTO publish_state (target_repo, status, dirty, active_job_id, lock_until)
     VALUES (?1, 'building', 0, ?2, ?3)
     ON CONFLICT(target_repo) DO UPDATE SET
       status = 'building',
       dirty = 0,
       active_job_id = excluded.active_job_id,
       lock_until = excluded.lock_until,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(targetRepo, jobId, lockUntil)
    .run();

  const createdJob = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
    .bind(jobId)
    .first<DeployJobRecord>();

  const dispatchRes = await dispatchToGitHub(env, createdJob!, input.passInputs);
  if (!dispatchRes.ok) {
    await env.DB.prepare(
      `UPDATE deploy_jobs SET status = 'failed', error_message = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?2`,
    )
      .bind(dispatchRes.error || "Dispatch failed", jobId)
      .run();

    await env.DB.prepare(
      `UPDATE publish_state SET status = 'idle', active_job_id = NULL, lock_until = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE target_repo = ?1`,
    )
      .bind(targetRepo)
      .run();

    const failedJob = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
      .bind(jobId)
      .first<DeployJobRecord>();
    return {
      job: failedJob!,
      dispatched: false,
      note: dispatchRes.error,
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
      repo: targetRepo,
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

export async function completeDeployJob(
  env: GeoHiveEnv,
  input: {
    jobId: string;
    status: "running" | "succeeded" | "failed";
    githubRunId?: string | null;
    commitSha?: string | null;
    errorMessage?: string | null;
  },
): Promise<{ job: DeployJobRecord; followUpDispatched: string | null }> {
  const existing = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
    .bind(input.jobId)
    .first<DeployJobRecord>();
  if (!existing) {
    throw new Error("Deploy job not found");
  }

  await env.DB.prepare(
    `UPDATE deploy_jobs
     SET status = ?1,
         github_run_id = COALESCE(?2, github_run_id),
         commit_sha = COALESCE(?3, commit_sha),
         error_message = COALESCE(?4, error_message),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?5`,
  )
    .bind(
      input.status,
      input.githubRunId || null,
      input.commitSha || null,
      input.errorMessage || null,
      existing.id,
    )
    .run();

  let followUpDispatched: string | null = null;
  if (input.status === "succeeded" || input.status === "failed") {
    await writeAuditLog(env, {
      actorId: existing.initiated_by_id,
      actorEmail: existing.initiated_by_email,
      action: `deploy.${input.status}`,
      targetType: "deploy_job",
      targetId: existing.id,
      metadata: {
        githubRunId: input.githubRunId || null,
        commitSha: input.commitSha || null,
      },
    });

    const pub = await env.DB.prepare("SELECT * FROM publish_state WHERE target_repo = ?1")
      .bind(existing.target_repo)
      .first<PublishStateRecord>();

    if (pub?.dirty === 1) {
      const nextJob = await env.DB.prepare(
        "SELECT * FROM deploy_jobs WHERE target_repo = ?1 AND status = 'queued' ORDER BY created_at DESC LIMIT 1",
      )
        .bind(existing.target_repo)
        .first<DeployJobRecord>();

      if (nextJob) {
        const lockUntil = new Date(Date.now() + LOCK_DURATION_MS).toISOString();
        await env.DB.prepare(
          `UPDATE publish_state
           SET status = 'building', dirty = 0, active_job_id = ?1, lock_until = ?2,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE target_repo = ?3`,
        )
          .bind(nextJob.id, lockUntil, existing.target_repo)
          .run();

        const res = await dispatchToGitHub(env, nextJob);
        if (res.ok) {
          await env.DB.prepare(
            `UPDATE deploy_jobs SET status = 'dispatched', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?1`,
          )
            .bind(nextJob.id)
            .run();
          followUpDispatched = nextJob.id;
        } else {
          await env.DB.prepare(
            `UPDATE deploy_jobs SET status = 'failed', error_message = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?2`,
          )
            .bind(res.error || "Follow-up dispatch failed", nextJob.id)
            .run();
          await env.DB.prepare(
            `UPDATE publish_state SET status = 'idle', active_job_id = NULL, lock_until = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE target_repo = ?1`,
          )
            .bind(existing.target_repo)
            .run();
        }
      } else {
        await env.DB.prepare(
          `UPDATE publish_state SET status = 'idle', dirty = 0, active_job_id = NULL, lock_until = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE target_repo = ?1`,
        )
          .bind(existing.target_repo)
          .run();
      }
    } else {
      await env.DB.prepare(
        `UPDATE publish_state SET status = 'idle', dirty = 0, active_job_id = NULL, lock_until = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE target_repo = ?1`,
      )
        .bind(existing.target_repo)
        .run();
    }
  }

  const updated = await env.DB.prepare("SELECT * FROM deploy_jobs WHERE id = ?1")
    .bind(existing.id)
    .first<DeployJobRecord>();
  return { job: updated!, followUpDispatched };
}
