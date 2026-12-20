import { useCallback, useEffect, useState } from "react";
import type { EmailOutboxRecord } from "../lib/types";

interface Props {
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

type OutboxListRow = Omit<EmailOutboxRecord, "text_body" | "html_body">;

const CATEGORY_OPTIONS: Array<[string, string]> = [
  ["", "All types"],
  ["events-broadcast", "Broadcasts"],
  ["events", "Events"],
  ["invites", "Invites & Role Changes"],
  ["transactional", "Transactional"],
  ["tlm", "TLM"],
  ["applications", "Applications"],
  ["keepalive", "Keepalive"],
];

function statusTagClass(status: string): string {
  if (status === "sent") return "tag tag--ok";
  if (status === "failed" || status === "rejected") return "tag tag--err";
  return "tag tag--warn";
}

export default function EmailPanel({ onBanner }: Props) {
  const [emails, setEmails] = useState<OutboxListRow[]>([]);
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("queued");
  const [selected, setSelected] = useState<EmailOutboxRecord | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actingId, setActingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (category) params.set("category", category);
      if (status) params.set("status", status);
      params.set("limit", "50");
      const res = await fetch(`/api/email/outbox?${params.toString()}`);
      const data = (await res.json().catch(() => ({}))) as { emails?: OutboxListRow[]; error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Failed to load email outbox." });
        return;
      }
      setEmails(data.emails || []);
    } finally {
      setLoading(false);
    }
  }, [category, status, onBanner]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshSelected = async (id: string) => {
    const res = await fetch(`/api/email/outbox/${encodeURIComponent(id)}`);
    if (res.ok) {
      const data = (await res.json()) as { email: EmailOutboxRecord };
      setSelected(data.email);
    }
  };

  const handlePreview = async (id: string) => {
    const res = await fetch(`/api/email/outbox/${encodeURIComponent(id)}`);
    const data = (await res.json().catch(() => ({}))) as { email?: EmailOutboxRecord; error?: string };
    if (!res.ok || !data.email) {
      onBanner({ kind: "err", text: data.error || "Failed to load email preview." });
      return;
    }
    setSelected(data.email);
    setRejectReason("");
  };

  const handleApprove = async (id: string) => {
    setActingId(id);
    try {
      const res = await fetch(`/api/email/outbox/${encodeURIComponent(id)}/approve`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; ok?: boolean; provider?: string | null };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Approval failed." });
        return;
      }
      onBanner({
        kind: data.ok ? "ok" : "err",
        text: data.ok
          ? `Email approved and sent via ${data.provider || "provider"}.`
          : "Email approved but delivery failed — open the row to see the provider error and retry.",
      });
      await load();
      await refreshSelected(id);
    } finally {
      setActingId(null);
    }
  };

  const handleApproveCampaign = async (campaignId: string) => {
    setActingId(campaignId);
    try {
      const res = await fetch(`/api/email/outbox/campaigns/${encodeURIComponent(campaignId)}/approve`, {
        method: "POST",
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        sentCount?: number;
        failedCount?: number;
        total?: number;
      };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Campaign approval failed." });
        return;
      }
      onBanner({
        kind: (data.sentCount ?? 0) > 0 ? "ok" : "err",
        text: `Campaign processed: ${data.sentCount ?? 0}/${data.total ?? 0} sent, ${data.failedCount ?? 0} failed.`,
      });
      await load();
      if (selected?.campaign_id === campaignId && selected.id) await refreshSelected(selected.id);
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async () => {
    if (!selected) return;
    setActingId(selected.id);
    try {
      const res = await fetch(`/api/email/outbox/${encodeURIComponent(selected.id)}/reject`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: rejectReason }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Rejection failed." });
        return;
      }
      onBanner({ kind: "ok", text: "Email rejected — nothing was sent." });
      setSelected(null);
      setRejectReason("");
      await load();
    } finally {
      setActingId(null);
    }
  };

  const actionable = selected && (selected.status === "queued" || selected.status === "failed");

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Emails to approve</h3>
      <p style={{ fontSize: "0.84rem" }}>
        Human-authored event/broadcast mail queues here first and is only sent after a Core Admin
        approves it. Senders need the <code>email</code> capability (People &amp; roles, off by default);
        approving is Core-Admin-only. System mail (registration confirmations, TLM, digests,
        keepalive, roster invites) sends immediately and is still recorded here for audit.
      </p>

      <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "end" }}>
        <div className="field" style={{ minWidth: "180px" }}>
          <label htmlFor="eo-category">Type</label>
          <select id="eo-category" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORY_OPTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ minWidth: "160px" }}>
          <label htmlFor="eo-status">Status</label>
          <select id="eo-status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="queued">Queued (needs approval)</option>
            <option value="sending">Sending</option>
            <option value="sent">Sent</option>
            <option value="failed">Failed</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>
          {loading ? "Loading…" : "Refresh"}
        </button>
      </div>

      <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Subject / To</th>
              <th>Type</th>
              <th>Status</th>
              <th>Requested By</th>
              <th>Provider</th>
              <th>When</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {emails.length === 0 ? (
              <tr>
                <td colSpan={7}>No emails match this filter.</td>
              </tr>
            ) : (
              emails.map((email) => (
                <tr key={email.id}>
                  <td>
                    <strong>{email.subject}</strong>
                    <div className="mono" style={{ fontSize: "0.78rem" }}>
                      {email.to_name ? `${email.to_name} <${email.to_address}>` : email.to_address}
                    </div>
                    {email.campaign_id ? (
                      <div className="mono" style={{ fontSize: "0.72rem" }}>
                        campaign {email.campaign_id}
                      </div>
                    ) : null}
                  </td>
                  <td className="mono" style={{ fontSize: "0.78rem" }}>
                    {email.category}
                  </td>
                  <td>
                    <span className={statusTagClass(email.status)}>{email.status}</span>
                  </td>
                  <td className="mono" style={{ fontSize: "0.78rem" }}>
                    {email.requested_by_email || "system"}
                  </td>
                  <td className="mono" style={{ fontSize: "0.78rem" }}>
                    {email.provider_used || "—"}
                    {email.last_error ? (
                      <div style={{ color: "var(--rust)", fontSize: "0.72rem" }}>{email.last_error}</div>
                    ) : null}
                  </td>
                  <td className="mono" style={{ fontSize: "0.76rem" }}>
                    {email.created_at?.slice(0, 16).replace("T", " ")}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handlePreview(email.id)}
                      >
                        Preview
                      </button>
                      {(email.status === "queued" || email.status === "failed") && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={actingId !== null}
                          onClick={() => void handleApprove(email.id)}
                        >
                          {actingId === email.id
                            ? "Sending…"
                            : email.status === "failed"
                              ? "Retry Send"
                              : "Approve & Send"}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
          <h4 style={{ marginTop: 0 }}>Preview</h4>
          <p className="mono" style={{ fontSize: "0.8rem", margin: "0.25rem 0" }}>
            To: {selected.to_name ? `${selected.to_name} <${selected.to_address}>` : selected.to_address}
          </p>
          <p className="mono" style={{ fontSize: "0.8rem", margin: "0.25rem 0" }}>
            Subject: {selected.subject}
          </p>
          <p className="mono" style={{ fontSize: "0.8rem", margin: "0.25rem 0" }}>
            Status: {selected.status} · Type: {selected.category} · Requested by:{" "}
            {selected.requested_by_email || "system"}
            {selected.approved_by_email ? ` · Actioned by: ${selected.approved_by_email}` : ""}
          </p>
          {/* Text preview only: stored HTML is never injected into the dashboard. */}
          <pre
            style={{
              whiteSpace: "pre-wrap",
              background: "var(--paper)",
              border: "1px solid var(--line)",
              padding: "0.75rem",
              fontSize: "0.82rem",
              maxHeight: "320px",
              overflow: "auto",
            }}
          >
            {selected.text_body}
          </pre>
          {selected.rejection_reason ? (
            <p style={{ fontSize: "0.84rem" }}>
              <strong>Rejection reason:</strong> {selected.rejection_reason}
            </p>
          ) : null}
          {actionable ? (
            <>
              <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "end" }}>
                <div className="field" style={{ flex: "1 1 260px", marginBottom: 0 }}>
                  <label htmlFor="eo-reject-reason">Rejection reason (optional, shown to the requester)</label>
                  <input
                    id="eo-reject-reason"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Why is this not being sent?"
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={actingId !== null}
                  onClick={() => void handleApprove(selected.id)}
                >
                  {actingId === selected.id
                    ? "Sending…"
                    : selected.status === "failed"
                      ? "Retry Send"
                      : "Approve & Send"}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={actingId !== null}
                  onClick={() => void handleReject()}
                >
                  Reject
                </button>
                {selected.campaign_id ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={actingId !== null}
                    onClick={() => void handleApproveCampaign(selected.campaign_id!)}
                  >
                    Approve Whole Campaign
                  </button>
                ) : null}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
