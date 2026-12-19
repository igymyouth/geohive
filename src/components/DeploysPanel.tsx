import { useCallback, useEffect, useState } from "react";
import type { DeployJobRecord, SessionUser } from "../lib/types";

interface Props {
  initialUser: SessionUser;
  isCoreAdmin: boolean;
  canManageAnyEvent: boolean;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function DeploysPanel({ initialUser, isCoreAdmin, canManageAnyEvent, onBanner }: Props) {
  const [jobs, setJobs] = useState<DeployJobRecord[]>([]);
  const [publishState, setPublishState] = useState<{ status: string; dirty: number; active_job_id: string | null } | null>(null);
  const [deploySummary, setDeploySummary] = useState("Sync GeoHive event/chapter updates to igymweb");
  // Deploy target is fixed server-side (igymweb ci.yml on master) — see /api/deploy.

  const loadDeploys = useCallback(async () => {
    const res = await fetch("/api/deploy");
    if (res.ok) {
      const data = (await res.json()) as {
        jobs: DeployJobRecord[];
        publishState?: { status: string; dirty: number; active_job_id: string | null } | null;
      };
      setJobs(data.jobs || []);
      setPublishState(data.publishState || null);
    }
  }, []);

  useEffect(() => {
    loadDeploys();
  }, [loadDeploys]);

  const handleTriggerDeploy = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/deploy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        summary: deploySummary,
        scope: isCoreAdmin ? "global" : "chapter",
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      dispatched?: boolean;
      coalesced?: boolean;
      note?: string;
      error?: string;
    };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to dispatch deploy." });
      return;
    }
    onBanner({
      kind: data.dispatched || data.coalesced ? "ok" : "err",
      text: data.dispatched
        ? "GitHub Actions build dispatched."
        : data.note || "Job logged, but GitHub dispatch did not execute.",
    });
    await loadDeploys();
  };

  return (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <form onSubmit={handleTriggerDeploy} className="card">
            <h3 style={{ marginTop: 0 }}>Rebuild i-gymyouth.org</h3>
            <p style={{ fontSize: "0.9rem" }}>
              Executed by <strong>IGYM Bot</strong> on GitHub Actions, recorded in D1 &amp; commit metadata for{" "}
              <span className="mono">
                {initialUser.displayName} &lt;{initialUser.email}&gt;
              </span>
              .
            </p>
            <p style={{ fontSize: "0.9rem" }}>
              Target is fixed: igymweb <span className="mono">ci.yml</span> on <span className="mono">master</span> (the
              same verify + Cloudflare deploy that runs on every push). Use this for an on-demand rebuild, e.g. to
              refresh prerendered pages from current GeoHive content.
            </p>
            <div className="field">
              <label htmlFor="dep-sum">Build Summary</label>
              <textarea
                id="dep-sum"
                required
                value={deploySummary}
                onChange={(e) => setDeploySummary(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={!canManageAnyEvent}>
              Dispatch Build
            </button>
          </form>

          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0 }}>Recent website updates</h3>
              {publishState && (
                <span className={`tag ${publishState.status === "building" ? "tag--warn" : "tag--ok"} mono`}>
                  lock: {publishState.status}{publishState.dirty ? " (dirty)" : ""}
                </span>
              )}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Initiated By</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.length === 0 ? (
                    <tr>
                      <td colSpan={3}>No deploy jobs yet.</td>
                    </tr>
                  ) : (
                    jobs.map((j) => (
                      <tr key={j.id}>
                        <td>
                          <strong>{j.summary}</strong>
                          <div className="mono" style={{ fontSize: "0.76rem" }}>
                            {j.workflow_file} @ {j.target_branch}
                          </div>
                          {(j.commit_sha || j.github_run_id) && (
                            <div className="mono" style={{ fontSize: "0.74rem", color: "var(--ink-soft)" }}>
                              {j.commit_sha ? `sha: ${j.commit_sha.slice(0, 7)} ` : ""}
                              {j.github_run_id ? `run: #${j.github_run_id}` : ""}
                            </div>
                          )}
                          {j.error_message && (
                            <div style={{ color: "var(--err)", fontSize: "0.78rem" }}>{j.error_message}</div>
                          )}
                        </td>
                        <td>
                          {j.initiated_by_name}
                          <div className="mono" style={{ fontSize: "0.76rem" }}>{j.initiated_by_email}</div>
                        </td>
                        <td>
                          <span
                            className={`tag ${
                              j.status === "dispatched" || j.status === "succeeded"
                                ? "tag--ok"
                                : j.status === "failed"
                                  ? "tag--err"
                                  : "tag--warn"
                            }`}
                          >
                            {j.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
  );
}
