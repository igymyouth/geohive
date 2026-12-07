import { useCallback, useEffect, useState } from "react";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { ApplicationTriageRecord, AuditLogRecord, SessionUser } from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function ApplicationsBridgePanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  const [collection, setCollection] = useState<"Applications" | "Chapters">(
    isCoreAdmin ? "Applications" : "Chapters",
  );
  const [docs, setDocs] = useState<Array<{ id: string; data: Record<string, unknown> }>>([]);
  const [triageMap, setTriageMap] = useState<Record<string, ApplicationTriageRecord>>({});
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [search, setSearch] = useState("");
  const [note, setNote] = useState("");
  const [chapterPick, setChapterPick] = useState<Record<string, string>>({});
  const [triageNotes, setTriageNotes] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/igymweb/applications?collection=${encodeURIComponent(collection)}`);
    const data = (await res.json().catch(() => ({}))) as {
      documents?: Array<{ id: string; data: Record<string, unknown> }>;
      note?: string;
      error?: string;
    };
    setDocs(data.documents || []);
    setNote(data.error || data.note || "");

    if (isCoreAdmin && collection === "Applications") {
      const [trRes, audRes] = await Promise.all([
        fetch("/api/igymweb/triage"),
        fetch("/api/audit"),
      ]);
      if (trRes.ok) {
        const trJson = (await trRes.json()) as { triage: ApplicationTriageRecord[] };
        const map: Record<string, ApplicationTriageRecord> = {};
        for (const t of trJson.triage || []) map[t.firestore_doc_id] = t;
        setTriageMap(map);
      }
      if (audRes.ok) {
        const audJson = (await audRes.json()) as { logs: AuditLogRecord[] };
        setAuditLogs(audJson.logs || []);
      }
    }
  }, [collection, isCoreAdmin]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCheckNotify = async () => {
    const res = await fetch("/api/igymweb/notify-new", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      newCount?: number;
      emailed?: boolean;
    };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Digest check failed." });
      return;
    }
    onBanner({
      kind: "ok",
      text:
        (data.newCount ?? 0) === 0
          ? "No unseen Applications in Firestore."
          : `Found ${data.newCount} new application(s). Email alert sent: ${data.emailed ? "yes" : "no"}.`,
    });
    await loadData();
  };

  const handleTriage = async (
    doc: { id: string; data: Record<string, unknown> },
    status: ApplicationTriageRecord["status"],
    approveAndAddMember = false,
  ) => {
    const res = await fetch("/api/igymweb/triage", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        firestoreDocId: doc.id,
        applicantName: String(doc.data.name || ""),
        applicantEmail: String(doc.data.email || ""),
        location: String(doc.data.location || ""),
        interest: String(doc.data.interest || ""),
        status,
        notes: triageNotes[doc.id] ?? triageMap[doc.id]?.notes ?? "",
        assignedChapterCode: chapterPick[doc.id] ?? triageMap[doc.id]?.assigned_chapter_code ?? "",
        approveAndAddMember,
      }),
    });
    const out = (await res.json().catch(() => ({}))) as { error?: string; addedMemberId?: string | null };
    if (!res.ok) {
      onBanner({ kind: "err", text: out.error || "Triage update failed." });
      return;
    }
    onBanner({
      kind: "ok",
      text: approveAndAddMember
        ? "Approved and added applicant to public chapter members list."
        : `Updated triage status to "${status}".`,
    });
    await loadData();
  };

  const filtered = docs.filter((d) => {
    if (!search.trim()) return true;
    const hay = `${d.id} ${JSON.stringify(d.data)}`.toLowerCase();
    return hay.includes(search.trim().toLowerCase());
  });

  const exportCsv = () => {
    const lines = [
      "doc_id,name,email,location,interest,triage_status",
      ...filtered.map((d) =>
        [
          d.id,
          d.data.name || "",
          d.data.email || "",
          d.data.location || "",
          d.data.interest || "",
          triageMap[d.id]?.status || "new",
        ]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `igymweb-${collection.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
          <h3 style={{ margin: 0 }}>Applications Monitor &amp; igymweb Bridge ({filtered.length})</h3>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            {isCoreAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setCollection("Applications")}
                  className={`btn btn-sm ${collection === "Applications" ? "btn-primary" : "btn-ghost"}`}
                >
                  Applications
                </button>
                <button type="button" onClick={handleCheckNotify} className="btn btn-ghost btn-sm">
                  Check &amp; Notify New
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setCollection("Chapters")}
              className={`btn btn-sm ${collection === "Chapters" ? "btn-primary" : "btn-ghost"}`}
            >
              Chapters
            </button>
            <button type="button" onClick={exportCsv} className="btn btn-ghost btn-sm">
              Export CSV
            </button>
          </div>
        </div>

        <div className="field" style={{ marginTop: "1rem", maxWidth: "400px" }}>
          <label htmlFor="fs-search">Filter Documents</label>
          <input
            id="fs-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, email, country, interest..."
          />
        </div>

        {note && <div className="notice" style={{ marginBottom: "1rem" }}>{note}</div>}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Submission / Doc</th>
                <th>Details</th>
                {isCoreAdmin && collection === "Applications" && <th>Triage &amp; Chapter Action</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={3}>No documents match.</td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const tr = triageMap[d.id];
                  return (
                    <tr key={d.id}>
                      <td>
                        <strong>{String(d.data.name || d.id)}</strong>
                        <div className="mono" style={{ fontSize: "0.76rem" }}>
                          {String(d.data.email || d.id)}
                        </div>
                        {tr && <span className="tag" style={{ marginTop: "0.3rem" }}>{tr.status}</span>}
                      </td>
                      <td>
                        <div style={{ fontSize: "0.86rem" }}>
                          {d.data.location ? <div><strong>Location:</strong> {String(d.data.location)}</div> : null}
                          {d.data.interest ? <div><strong>Interest:</strong> {String(d.data.interest)}</div> : null}
                          {d.data.phone ? <div><strong>Phone:</strong> {String(d.data.phone)}</div> : null}
                          {d.data.message ? <div>{String(d.data.message)}</div> : null}
                          {collection === "Chapters" && (
                            <pre className="mono" style={{ margin: 0, fontSize: "0.74rem", whiteSpace: "pre-wrap" }}>
                              {JSON.stringify(d.data, null, 2)}
                            </pre>
                          )}
                        </div>
                      </td>
                      {isCoreAdmin && collection === "Applications" && (
                        <td>
                          <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                            <input
                              placeholder="Chapter ISO-2 (e.g. in)"
                              value={chapterPick[d.id] ?? tr?.assigned_chapter_code ?? ""}
                              onChange={(e) => setChapterPick((p) => ({ ...p, [d.id]: e.target.value }))}
                              style={{ padding: "0.3rem 0.45rem", fontSize: "0.8rem" }}
                            />
                            <input
                              placeholder="Triage notes"
                              value={triageNotes[d.id] ?? tr?.notes ?? ""}
                              onChange={(e) => setTriageNotes((p) => ({ ...p, [d.id]: e.target.value }))}
                              style={{ padding: "0.3rem 0.45rem", fontSize: "0.8rem" }}
                            />
                            <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => handleTriage(d, "reviewed")}
                              >
                                Reviewed
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleTriage(d, "approved", true)}
                              >
                                Approve + Add
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => handleTriage(d, "archived")}
                              >
                                Archive
                              </button>
                            </div>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {isCoreAdmin && auditLogs.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Recent Audit Log ({auditLogs.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Target</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.slice(0, 25).map((log) => (
                  <tr key={log.id}>
                    <td className="mono" style={{ fontSize: "0.75rem" }}>{log.created_at}</td>
                    <td className="mono" style={{ fontSize: "0.78rem" }}>{log.actor_email || "-"}</td>
                    <td className="mono">{log.action}</td>
                    <td className="mono" style={{ fontSize: "0.75rem" }}>
                      {log.target_type}:{log.target_id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
