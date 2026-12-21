import { useState } from "react";
import { formatSimpleMarkdown } from "../lib/validation";
import type { TlmCollectionRecord, TlmItemRecord, TlmProgressRecord } from "../lib/types";
import type { SanitizedQuizQuestion } from "../lib/tlm";

export interface PortalItem extends Omit<TlmItemRecord, "quiz_json"> {
  quizQuestions: SanitizedQuizQuestion[];
}

export interface PortalCollection extends TlmCollectionRecord {
  items: PortalItem[];
}

interface Props {
  collections: PortalCollection[];
  initialProgress: TlmProgressRecord[];
  actorLabel: string;
  /** Hides the Sign in button in the empty state for signed-in people. */
  signedIn?: boolean;
  canTrackProgress: boolean;
  ticketToken?: string;
}

export default function TlmPortal({
  collections,
  initialProgress,
  actorLabel,
  canTrackProgress,
  signedIn = false,
  ticketToken,
}: Props) {
  const [selectedColId, setSelectedColId] = useState(collections[0]?.id || "");
  const [progressMap, setProgressMap] = useState<Record<string, TlmProgressRecord>>(() => {
    const m: Record<string, TlmProgressRecord> = {};
    for (const p of initialProgress) m[p.item_id] = p;
    return m;
  });
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number[]>>({});
  const [feedback, setFeedback] = useState("");

  const activeCol = collections.find((c) => c.id === selectedColId) || collections[0];
  if (!activeCol) {
    return (
      <div className="card" style={{ maxWidth: "760px" }}>
        <h3 style={{ marginTop: 0, fontSize: "1.3rem" }}>No materials available to you yet</h3>
        <p style={{ color: "var(--ink-soft)" }}>
          Some modules are open to everyone; others open after you register for an I-GYM event (use the link in your
          event pass email) or when you sign in as an I-GYM member.
        </p>
        <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
          <a href="/events" className="btn btn-primary btn-sm">
            Browse events
          </a>
          {!signedIn && (
            <a href="/login" className="btn btn-ghost btn-sm">
              Sign in
            </a>
          )}
        </div>
      </div>
    );
  }

  const requiredItems = activeCol.items.filter((it) => it.is_required === 1);
  const completedRequired = requiredItems.filter((it) => progressMap[it.id]?.completed === 1).length;
  const pct =
    requiredItems.length > 0 ? Math.round((completedRequired / requiredItems.length) * 100) : 0;

  const toggleComplete = async (item: PortalItem) => {
    setFeedback("");
    const current = progressMap[item.id]?.completed === 1;
    const res = await fetch("/api/tlm/progress", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: item.id,
        completed: !current,
        ticketToken,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; completed?: boolean };
    if (!res.ok) {
      setFeedback(data.error || "Unable to update progress.");
      return;
    }
    setProgressMap((prev) => ({
      ...prev,
      [item.id]: {
        id: prev[item.id]?.id || item.id,
        item_id: item.id,
        actor_key: "",
        completed: data.completed ? 1 : 0,
        quiz_score: prev[item.id]?.quiz_score ?? null,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    }));
  };

  const submitQuiz = async (item: PortalItem) => {
    setFeedback("");
    const answers = quizAnswers[item.id] || [];
    const res = await fetch("/api/tlm/progress", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        itemId: item.id,
        answers,
        ticketToken,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      quizScore?: number;
      quizDetail?: { correctCount: number; totalQuestions: number };
    };
    if (!res.ok) {
      setFeedback(data.error || "Unable to grade quiz.");
      return;
    }
    setProgressMap((prev) => ({
      ...prev,
      [item.id]: {
        id: prev[item.id]?.id || item.id,
        item_id: item.id,
        actor_key: "",
        completed: 1,
        quiz_score: data.quizScore ?? 0,
        completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    }));
    setFeedback(
      `Quiz graded: ${data.quizDetail?.correctCount ?? 0}/${data.quizDetail?.totalQuestions ?? 0} (${data.quizScore ?? 0}%).`,
    );
  };

  return (
    <div className="tlm-portal-grid">
      <aside className="card">
        <span className="eyebrow" style={{ marginBottom: "0.4rem" }}>
          Modules ({collections.length})
        </span>
        <p className="mono" style={{ fontSize: "0.75rem", marginBottom: "1rem" }}>
          Viewer: {actorLabel}
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
          {collections.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedColId(c.id)}
              className={`btn btn-sm ${c.id === activeCol.id ? "btn-primary" : "btn-ghost"}`}
              style={{ justifyContent: "space-between", textAlign: "left" }}
            >
              <span>{c.title}</span>
              <span className="mono" style={{ fontSize: "0.7rem" }}>
                {c.items.length}
              </span>
            </button>
          ))}
        </div>
      </aside>

      <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <div>
              <span className="tag">{activeCol.visibility.replace("_", " ")}</span>
              {activeCol.chapter_code && (
                <span className="tag" style={{ marginLeft: "0.4rem" }}>
                  {activeCol.chapter_code.toUpperCase()}
                </span>
              )}
            </div>
            {canTrackProgress && requiredItems.length > 0 && (
              <span className={`tag ${pct === 100 ? "tag--ok" : "tag--warn"} mono`}>
                Progress: {completedRequired}/{requiredItems.length} ({pct}%)
              </span>
            )}
          </div>
          <h2 style={{ marginTop: "0.65rem", marginBottom: "0.4rem", fontSize: "1.8rem" }}>
            {activeCol.title}
          </h2>
          <p style={{ marginBottom: 0 }}>{activeCol.summary}</p>
          {pct === 100 && requiredItems.length > 0 && (
            <div className="notice notice--ok" style={{ marginTop: "1rem" }}>
              Module completed! ({actorLabel} · {activeCol.title})
            </div>
          )}
        </div>

        {feedback && <div className="notice">{feedback}</div>}

        {activeCol.items.length === 0 ? (
          <div className="card">
            <p style={{ margin: 0 }}>No released items in this module yet.</p>
          </div>
        ) : (
          activeCol.items.map((item, idx) => {
            const prog = progressMap[item.id];
            const isDone = prog?.completed === 1;
            return (
              <article key={item.id} className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                    <span className="tag mono">#{idx + 1}</span>
                    <span className="tag">{item.item_type}</span>
                    {isDone && <span className="tag tag--ok">Completed</span>}
                    {prog?.quiz_score !== null && prog?.quiz_score !== undefined && (
                      <span className="tag tag--ok mono">Score: {prog.quiz_score}%</span>
                    )}
                  </div>
                  {canTrackProgress && item.item_type !== "quiz" && (
                    <button
                      type="button"
                      className={`btn btn-sm ${isDone ? "btn-ghost" : "btn-primary"}`}
                      onClick={() => toggleComplete(item)}
                    >
                      {isDone ? "Mark Incomplete" : "Mark Complete"}
                    </button>
                  )}
                </div>

                <h3 style={{ marginTop: "0.75rem", marginBottom: "0.5rem", fontSize: "1.35rem" }}>
                  {item.title}
                </h3>

                {item.content_md && (
                  <div
                    dangerouslySetInnerHTML={{ __html: formatSimpleMarkdown(item.content_md) }}
                  />
                )}

                {item.resource_url && (() => {
                  const isB2 = item.resource_url.startsWith("b2://");
                  // Defense in depth: only http(s) resources render as links,
                  // even if a legacy row contains another scheme.
                  let externalUrl = "";
                  if (!isB2) {
                    try {
                      const parsed = new URL(item.resource_url);
                      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
                        externalUrl = parsed.toString();
                      }
                    } catch {
                      externalUrl = "";
                    }
                  }
                  if (!isB2 && !externalUrl) return null;
                  const baseUrl = isB2
                    ? `/api/tlm/items/${encodeURIComponent(item.id)}/download${
                        ticketToken ? `?t=${encodeURIComponent(ticketToken)}` : ""
                      }`
                    : externalUrl;
                  const downloadHref = isB2
                    ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}download=1`
                    : externalUrl;
                  return (
                    <div style={{ marginTop: "0.75rem" }}>
                      {isB2 && item.item_type === "video" && (
                        <video
                          controls
                          preload="metadata"
                          src={baseUrl}
                          style={{ width: "100%", maxHeight: "360px", marginBottom: "0.5rem", border: "1px solid var(--line)" }}
                        />
                      )}
                      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                        <a
                          href={baseUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-ghost btn-sm"
                        >
                          {isB2 ? "Open File" : "Open Resource"} &#8599;
                        </a>
                        {isB2 && (
                          <a href={downloadHref} className="btn btn-primary btn-sm">
                            Download
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {item.item_type === "quiz" && item.quizQuestions.length > 0 && (
                  <div style={{ marginTop: "1rem", paddingTop: "0.75rem", borderTop: "1px solid var(--line)" }}>
                    {item.quizQuestions.map((q, qIdx) => (
                      <div key={qIdx} style={{ marginBottom: "1rem" }}>
                        <p style={{ fontWeight: 600, color: "var(--ink)", marginBottom: "0.4rem" }}>
                          {qIdx + 1}. {q.prompt}
                        </p>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem" }}>
                          {q.options.map((opt, optIdx) => (
                            <label key={optIdx} style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                              <input
                                type="radio"
                                name={`q-${item.id}-${qIdx}`}
                                checked={(quizAnswers[item.id]?.[qIdx] ?? -1) === optIdx}
                                onChange={() => {
                                  setQuizAnswers((prev) => {
                                    const next = [...(prev[item.id] || [])];
                                    next[qIdx] = optIdx;
                                    return { ...prev, [item.id]: next };
                                  });
                                }}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                    {canTrackProgress && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => submitQuiz(item)}
                      >
                        Submit Quiz
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
